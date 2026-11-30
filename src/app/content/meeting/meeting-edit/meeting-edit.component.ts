import {Component, DestroyRef, inject, OnInit} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {MatIcon} from '@angular/material/icon';
import {TranslatePipe} from '@ngx-translate/core';
import {combineLatest, firstValueFrom} from 'rxjs';
import {
    Location, LocationService, Meeting, MeetingCourse, MeetingImpl, MeetingSeries, MeetingSeriesService,
    MeetingService, MeetingStates, MEET_ID_PATTERN
} from '@swimresults/angular';
import {GroupBoxComponent} from '../../../layout/group-box/group-box.component';
import {UtcDateTimeInputComponent} from '../../../layout/element/utc-date-time-input/utc-date-time-input.component';
import {AuthService} from '../../../core/service/auth.service';
import {CurrentMeetingService} from '../../../core/service/current-meeting.service';
import {MeetingListService} from '../../../core/service/meeting-list.service';
import {SnackBarService} from '../../../core/service/ui/snack-bar.service';
import {
    linesToList, meetingsOfSeries, normalizeMeetId, shiftOneYear, suggestMeetId
} from '../../../core/function/meeting-form.functions';

/** Select value for "create a new series / location". */
export const NEW = '__new__';

interface Message {
    type: 'success' | 'info' | 'warning' | 'danger';
    key: string;
    detail?: string;
}

/**
 * Create a meeting (`meetings/new`, optionally `?from=<meeting id>` to copy a previous iteration) or edit one
 * (`meetings/:id`). New meetings wait for an admin's approval; the creator gets access to them in Keycloak.
 */
@Component({
    selector: 'sr-meeting-edit',
    imports: [FormsModule, RouterLink, MatIcon, TranslatePipe, GroupBoxComponent, UtcDateTimeInputComponent],
    templateUrl: './meeting-edit.component.html',
    styleUrl: './meeting-edit.component.scss'
})
export class MeetingEditComponent implements OnInit {
    private route = inject(ActivatedRoute);
    private router = inject(Router);
    private meetingService = inject(MeetingService);
    private seriesService = inject(MeetingSeriesService);
    private locationService = inject(LocationService);
    private meetingListService = inject(MeetingListService);
    private currentMeetingService = inject(CurrentMeetingService);
    private authService = inject(AuthService);
    private snackBar = inject(SnackBarService);
    private destroyRef = inject(DestroyRef);

    readonly NEW = NEW;
    readonly states = Object.values(MeetingStates);

    /** undefined while creating */
    meeting?: MeetingImpl;
    loading = true;
    saving = false;
    message?: Message;

    series: MeetingSeries[] = [];
    locations: Location[] = [];
    /** public (approved) and manageable meetings: sources for a new iteration */
    knownMeetings: MeetingImpl[] = [];

    seriesId = '';
    newSeries = {name_full: '', name_medium: '', name_short: ''};
    sourceId = '';

    meetId = '';
    meetIdTouched = false;
    dateStart = '';
    dateEnd = '';
    course: MeetingCourse | '' = '';
    locationId = '';
    newLocation = {name: '', street: '', number: '', postal_code: '', city: '', lanes: 0};
    state: MeetingStates = MeetingStates.ANNOUNCED;
    subtitlesText = '';

    get creating(): boolean {
        return !this.meeting;
    }

    get selectedSeries(): MeetingSeries | undefined {
        return this.series.find(s => s._id === this.seriesId);
    }

    get source(): MeetingImpl | undefined {
        return this.knownMeetings.find(m => m._id === this.sourceId);
    }

    get seriesMeetings(): MeetingImpl[] {
        return meetingsOfSeries(this.knownMeetings, this.seriesId);
    }

    /** With a source, only meet_id and dates are entered; everything else is copied. */
    get copying(): boolean {
        return this.creating && !!this.source;
    }

    get meetIdValid(): boolean {
        return MEET_ID_PATTERN.test(this.meetId);
    }

    ngOnInit() {
        combineLatest([this.route.paramMap, this.route.queryParamMap])
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(([params, query]) => this.load(params.get('id'), query.get('from'), query.has('created')));
    }

    private async load(id: string | null, fromId: string | null, created: boolean) {
        this.loading = true;
        this.message = created ? {type: 'success', key: 'MEETING_MANAGEMENT.CREATED'} : undefined;
        try {
            const [series, locations, publicMeetings] = await Promise.all([
                firstValueFrom(this.seriesService.getSeries()),
                firstValueFrom(this.locationService.getLocations()),
                firstValueFrom(this.meetingService.getMeetings()),
            ]);
            this.series = [...(series ?? [])].sort((a, b) => (a.name_full ?? '').localeCompare(b.name_full ?? ''));
            this.locations = [...(locations ?? [])].sort((a, b) => (a.name ?? a.city ?? '').localeCompare(b.name ?? b.city ?? ''));
            const managed = await firstValueFrom(this.meetingListService.meetings);
            this.knownMeetings = [...managed, ...(publicMeetings ?? []).map(m => new MeetingImpl(m))];

            if (id) {
                this.fillFrom(new MeetingImpl(await firstValueFrom(this.meetingService.getMeetingById(id))));
            } else {
                this.meeting = undefined;
                await this.prepareCreate(fromId);
            }
        } catch (err) {
            this.fail(err, 'MEETING_MANAGEMENT.LOAD_FAILED');
        }
        this.loading = false;
    }

    private async prepareCreate(fromId: string | null) {
        if (fromId && !this.knownMeetings.some(m => m._id === fromId)) {
            this.knownMeetings.push(new MeetingImpl(await firstValueFrom(this.meetingService.getMeetingById(fromId))));
        }
        const from = this.knownMeetings.find(m => m._id === fromId);
        this.seriesId = from?.series?._id ?? '';
        this.sourceId = from?._id ?? '';
        this.applySource();
    }

    private fillFrom(meeting: MeetingImpl) {
        this.meeting = meeting;
        this.seriesId = meeting.series?._id ?? '';
        this.meetId = meeting.meet_id;
        this.dateStart = meeting.date_start;
        this.dateEnd = meeting.date_end;
        this.course = meeting.course ?? '';
        this.locationId = meeting.location?._id ?? '';
        this.state = meeting.state || MeetingStates.ANNOUNCED;
        this.subtitlesText = (meeting.subtitles ?? []).join('\n');
        if (meeting.isPending() && !this.message) {
            this.message = {type: 'info', key: 'MEETING_MANAGEMENT.UNDER_REVIEW'};
        }
        if (meeting.isRejected()) {
            this.message = {type: 'danger', key: 'MEETING_MANAGEMENT.REJECTED_NOTICE', detail: meeting.approval_note};
        }
    }

    seriesChanged() {
        // default: copy the newest meeting of the series
        this.sourceId = this.seriesMeetings[0]?._id ?? '';
        this.applySource();
    }

    /** Prefill from the selected source: same data, dates 52 weeks later, meet_id with the new year. */
    applySource() {
        const source = this.source;
        if (source) {
            this.dateStart = shiftOneYear(source.date_start);
            this.dateEnd = shiftOneYear(source.date_end);
            this.course = source.course ?? '';
            this.locationId = source.location?._id ?? '';
            this.subtitlesText = (source.subtitles ?? []).join('\n');
        } else {
            this.locationId = this.selectedSeries?.location?._id ?? this.locationId;
        }
        this.suggestMeetId();
    }

    dateStartChanged(value: string) {
        this.dateStart = value;
        if (!this.dateEnd || this.dateEnd < value) this.dateEnd = value;
        this.suggestMeetId();
    }

    meetIdChanged(value: string) {
        this.meetId = normalizeMeetId(value);
        this.meetIdTouched = this.meetId.length > 0;
    }

    private suggestMeetId() {
        if (!this.creating || this.meetIdTouched) return;
        const shortName = this.seriesId === NEW ? this.newSeries.name_short : this.selectedSeries?.name_short;
        this.meetId = suggestMeetId(shortName, this.source?.meet_id ?? this.seriesMeetings[0]?.meet_id, this.dateStart);
    }

    newSeriesShortNameChanged() {
        this.suggestMeetId();
    }

    /** Translation key of the first problem, or undefined if the form can be saved. */
    validate(): string | undefined {
        if (this.creating) {
            if (!this.seriesId) return 'MEETING_MANAGEMENT.ERROR.SERIES';
            if (this.seriesId === NEW && (!this.newSeries.name_full.trim() || !this.newSeries.name_short.trim())) return 'MEETING_MANAGEMENT.ERROR.SERIES_NAMES';
            if (!this.meetIdValid) return 'MEETING_MANAGEMENT.ERROR.MEET_ID';
        }
        if (!this.dateStart || !this.dateEnd) return 'MEETING_MANAGEMENT.ERROR.DATES';
        if (new Date(this.dateEnd) < new Date(this.dateStart)) return 'MEETING_MANAGEMENT.ERROR.DATE_ORDER';
        if (!this.copying && !this.course && this.creating) return 'MEETING_MANAGEMENT.ERROR.COURSE';
        if (!this.copying && this.locationId === NEW && !this.newLocation.name.trim() && !this.newLocation.city.trim()) return 'MEETING_MANAGEMENT.ERROR.LOCATION';
        return undefined;
    }

    async save() {
        const problem = this.validate();
        if (problem) {
            this.message = {type: 'warning', key: problem};
            return;
        }
        this.saving = true;
        this.message = undefined;
        try {
            if (this.creating) {
                await this.create();
            } else {
                await this.update();
            }
        } catch (err) {
            this.fail(err, 'MEETING_MANAGEMENT.SAVE_FAILED');
        }
        this.saving = false;
    }

    private async create() {
        let created: Meeting;
        if (this.copying) {
            created = await firstValueFrom(this.meetingService.createIteration(this.sourceId, {
                meet_id: this.meetId, date_start: this.dateStart, date_end: this.dateEnd,
            }));
        } else {
            const locationId = await this.ensureLocation();
            const series = await this.ensureSeries(locationId);
            created = await firstValueFrom(this.meetingService.createMeeting({
                meet_id: this.meetId,
                date_start: this.dateStart,
                date_end: this.dateEnd,
                course: this.course || undefined,
                series: {_id: series._id},
                location: locationId ? {_id: locationId} : undefined,
                organizer_id: series.organizer_id ?? '',
                state: MeetingStates.ANNOUNCED,
                subtitles: linesToList(this.subtitlesText),
            } as Meeting));
        }

        // the new Keycloak group only shows up in the events claim of a new token
        await this.authService.refreshToken().catch(err => console.warn('[MeetingEdit] token refresh failed', err));
        this.meetingListService.reload();
        this.currentMeetingService.setCurrentMeeting(new MeetingImpl(created));
        await this.router.navigate(['/meetings', created._id], {queryParams: {created: 1}});
    }

    private async update() {
        const meeting = this.meeting!;
        const locationId = await this.ensureLocation();
        const updated = await firstValueFrom(this.meetingService.updateMeeting({
            ...meeting,
            date_start: this.dateStart,
            date_end: this.dateEnd,
            course: this.course || undefined,
            state: this.state,
            series: {_id: this.seriesId} as MeetingSeries,
            location: (locationId ? {_id: locationId} : undefined) as Location,
            subtitles: linesToList(this.subtitlesText),
        }));
        const impl = new MeetingImpl(updated);
        this.fillFrom(impl);
        this.message = {type: 'success', key: impl.isPending() && meeting.isRejected() ? 'MEETING_MANAGEMENT.RESUBMITTED' : 'MEETING_MANAGEMENT.SAVED'};
        this.meetingListService.reload();
        if (this.currentMeetingService.currentMeetingValue?.meet_id === impl.meet_id) {
            this.currentMeetingService.setCurrentMeeting(impl);
        }
    }

    /** id of the selected location, after creating it if "new" is selected ('' for none). */
    private async ensureLocation(): Promise<string> {
        if (this.locationId !== NEW) return this.locationId;
        const location = await firstValueFrom(this.locationService.createLocation({
            name: this.newLocation.name.trim() || undefined,
            street: this.newLocation.street.trim() || undefined,
            number: this.newLocation.number.trim() || undefined,
            postal_code: this.newLocation.postal_code.trim() || undefined,
            city: this.newLocation.city.trim() || undefined,
            lanes: this.newLocation.lanes || undefined,
        }));
        this.locations = [...this.locations, location];
        this.locationId = location._id;
        return location._id;
    }

    private async ensureSeries(locationId: string): Promise<MeetingSeries> {
        if (this.seriesId !== NEW) return this.selectedSeries!;
        const series = await firstValueFrom(this.seriesService.createSeries({
            name_full: this.newSeries.name_full.trim(),
            name_medium: this.newSeries.name_medium.trim() || this.newSeries.name_full.trim(),
            name_short: this.newSeries.name_short.trim(),
            location: (locationId ? {_id: locationId} : undefined) as Location,
            organizer_id: '',
        }));
        this.series = [...this.series, series];
        this.seriesId = series._id;
        return series;
    }

    locationLabel(location: Location): string {
        return [location.name, location.city].filter(Boolean).join(', ') || location._id;
    }

    private fail(err: unknown, key: string) {
        console.error(err);
        const detail = (err as {message?: unknown})?.message;
        this.message = {type: 'danger', key, detail: typeof detail === 'string' ? detail : undefined};
        this.snackBar.openAndTranslate(key);
    }
}
