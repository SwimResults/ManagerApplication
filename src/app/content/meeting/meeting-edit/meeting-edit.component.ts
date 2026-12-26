import {Component, DestroyRef, EventEmitter, inject, Input, OnInit, Output, ChangeDetectionStrategy} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {SlicePipe} from '@angular/common';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {MatIcon} from '@angular/material/icon';
import {TranslatePipe} from '@ngx-translate/core';
import {combineLatest, distinctUntilChanged, firstValueFrom, map} from 'rxjs';
import {
    Location, LocationService, Meeting, MeetingCourse, MeetingData, MeetingImpl, MeetingLayout, MeetingSeries,
    MeetingSeriesService, MeetingService, MeetingStates, MEET_ID_PATTERN, Sponsor
} from '@swimresults/angular';
import type {MeetingIterationRequest} from '@swimresults/api/meeting';
import {GroupBoxComponent} from '../../../layout/group-box/group-box.component';
import {UtcDateTimeInputComponent} from '../../../layout/element/utc-date-time-input/utc-date-time-input.component';
import {AuthService} from '../../../core/service/auth.service';
import {CurrentMeetingService} from '../../../core/service/current-meeting.service';
import {MeetingListService} from '../../../core/service/meeting-list.service';
import {SnackBarService} from '../../../core/service/ui/snack-bar.service';
import {
    iterationValue, linesToList, meetingsOfSeries, normalizeMeetId, shiftOneYear, suggestIteration, suggestMeetId
} from '../../../core/function/meeting-form.functions';

/** Select value for "create a new series / location". */
export const NEW = '__new__';

interface Message {
    type: 'success' | 'info' | 'warning' | 'danger';
    key: string;
    detail?: string;
}

/** Text fields of `data` edited on the page (the flags and sponsors are separate). */
export const DATA_URL_FIELDS = ['website_url', 'livetiming_url', 'stream_url', 'stream_embed_url', 'instagram_url', 'facebook_url'] as const;
export const LAYOUT_URL_FIELDS = ['logo_url', 'logo_small_url', 'banner_url'] as const;
export const COLOR_FIELDS = ['primary', 'secondary', 'contrast'] as const;

/**
 * Create a meeting (`meetings/new`, optionally `?from=<meeting id>` to copy a previous iteration; or embedded in the
 * guided creation with `embedded` + `fromId`) or edit one (`meetings/:id`, or `meeting` for the meeting selected in
 * the header). New meetings wait for an admin's approval; the creator gets access to them in Keycloak.
 * Admins approve, reject or revoke the approval here too.
 */
@Component({
    selector: 'sr-meeting-edit',
    imports: [FormsModule, SlicePipe, RouterLink, MatIcon, TranslatePipe, GroupBoxComponent, UtcDateTimeInputComponent],
    templateUrl: './meeting-edit.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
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

    /** Part of another page (guided creation): no page header, emits `created` instead of navigating. */
    @Input() embedded = false;
    /** Embedded only: meeting to copy as the next iteration. */
    @Input() fromId?: string;
    @Output() created = new EventEmitter<MeetingImpl>();

    readonly NEW = NEW;
    readonly states = Object.values(MeetingStates);
    readonly dataUrlFields = DATA_URL_FIELDS;
    readonly layoutUrlFields = LAYOUT_URL_FIELDS;
    readonly colorFields = COLOR_FIELDS;

    /** undefined while creating */
    meeting?: MeetingImpl;
    loading = true;
    saving = false;
    message?: Message;
    roles: string[] = [];
    /** `meeting` route: edits the meeting selected in the header */
    current = false;
    /** current mode without a selected meeting */
    noSelection = false;
    confirmDelete = false;

    series: MeetingSeries[] = [];
    locations: Location[] = [];
    /** public (approved) and manageable meetings: sources for a new iteration */
    knownMeetings: MeetingImpl[] = [];

    seriesId = '';
    newSeries = {name_full: '', name_medium: '', name_short: ''};
    sourceId = '';

    meetId = '';
    meetIdTouched = false;
    /** null = no iteration */
    iteration: number | null = null;
    iterationTouched = false;
    dateStart = '';
    dateEnd = '';
    course: MeetingCourse | '' = '';
    locationId = '';
    newLocation = {name: '', street: '', number: '', postal_code: '', city: '', lanes: 0};
    state: MeetingStates = MeetingStates.ANNOUNCED;
    subtitlesText = '';

    // edit only
    tagsText = '';
    warningsText = '';
    unpublished = false;
    data: MeetingData = {};
    sponsors: Sponsor[] = [];
    layout: MeetingLayout = {color_set: {}};
    colors: Record<string, string> = {};
    reviewNote = '';

    get creating(): boolean {
        return !this.meeting;
    }

    get isAdmin(): boolean {
        return this.roles.includes('admin');
    }

    /** Managers may delete their meetings only while they are under review; admins always. */
    get canDelete(): boolean {
        return !!this.meeting && (this.isAdmin || !this.meeting.isApproved());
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

    /** With a source, only meet_id, iteration and dates are entered; everything else is copied. */
    get copying(): boolean {
        return this.creating && !!this.source;
    }

    get meetIdValid(): boolean {
        return MEET_ID_PATTERN.test(this.meetId);
    }

    ngOnInit() {
        this.authService.roles.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(roles => this.roles = roles);
        if (this.embedded) {
            this.load(null, this.fromId ?? null, false);
            return;
        }
        if (this.route.snapshot?.data?.['current']) {
            this.current = true;
            // only a different meeting reloads the form (saving here sets the same meeting again)
            this.currentMeetingService.currentMeeting.pipe(
                map(meeting => meeting?._id ?? ''),
                distinctUntilChanged(),
                takeUntilDestroyed(this.destroyRef),
            ).subscribe(id => this.load(id || null, null, false));
            return;
        }
        combineLatest([this.route.paramMap, this.route.queryParamMap])
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(([params, query]) => this.load(params.get('id'), query.get('from'), query.has('created')));
    }

    private async load(id: string | null, fromId: string | null, created: boolean) {
        this.noSelection = this.current && !id;
        if (this.noSelection) {
            this.meeting = undefined;
            this.message = undefined;
            this.loading = false;
            return;
        }
        this.loading = true;
        this.confirmDelete = false;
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
        this.iteration = meeting.iteration > 0 ? meeting.iteration : null;
        this.dateStart = meeting.date_start;
        this.dateEnd = meeting.date_end;
        this.course = meeting.course ?? '';
        this.locationId = meeting.location?._id ?? '';
        this.state = meeting.state || MeetingStates.ANNOUNCED;
        this.subtitlesText = (meeting.subtitles ?? []).join('\n');
        this.tagsText = (meeting.tags ?? []).join('\n');
        this.warningsText = (meeting.warnings ?? []).join('\n');
        this.unpublished = meeting.unpublished;
        this.data = {...(meeting.data ?? {})};
        this.sponsors = (meeting.data?.sponsors ?? []).map(s => ({...s}));
        this.layout = {...meeting.layout, color_set: {...meeting.layout?.color_set}};
        this.colors = {...(meeting.layout?.color_set ?? {})};
        this.reviewNote = meeting.approval_note;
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
        if (!this.iterationTouched) {
            this.iteration = suggestIteration(this.seriesMeetings);
        }
    }

    iterationChanged(value: number | null) {
        this.iteration = value === null || (value as unknown) === '' ? null : value;
        this.iterationTouched = true;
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

    addSponsor() {
        this.sponsors = [...this.sponsors, {name: '', image_url: '', website_url: ''}];
    }

    removeSponsor(index: number) {
        this.sponsors = this.sponsors.filter((_, i) => i !== index);
    }

    /** Translation key of the first problem, or undefined if the form can be saved. */
    validate(): string | undefined {
        if (this.creating) {
            if (!this.seriesId) return 'MEETING_MANAGEMENT.ERROR.SERIES';
            if (this.seriesId === NEW && (!this.newSeries.name_full.trim() || !this.newSeries.name_short.trim())) return 'MEETING_MANAGEMENT.ERROR.SERIES_NAMES';
            if (!this.meetIdValid) return 'MEETING_MANAGEMENT.ERROR.MEET_ID';
        }
        if (this.iteration !== null && !(Number.isInteger(this.iteration) && this.iteration > 0)) return 'MEETING_MANAGEMENT.ERROR.ITERATION';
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
        // always sent, so an empty field means "no iteration" (0) instead of the service's automatic numbering
        const iteration = iterationValue(this.iteration);
        if (this.copying) {
            const request: MeetingIterationRequest = {
                meet_id: this.meetId, date_start: this.dateStart, date_end: this.dateEnd, iteration,
            };
            created = await firstValueFrom(this.meetingService.createIteration(this.sourceId, request));
        } else {
            const locationId = await this.ensureLocation();
            const series = await this.ensureSeries(locationId);
            created = await firstValueFrom(this.meetingService.createMeeting({
                meet_id: this.meetId,
                iteration,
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
        const impl = new MeetingImpl(created);
        this.currentMeetingService.setCurrentMeeting(impl);
        if (this.embedded) {
            this.created.emit(impl);
            return;
        }
        await this.router.navigate(['/meetings', created._id], {queryParams: {created: 1}});
    }

    /** The edited meeting as sent to PUT meeting (all fields: the service replaces the document). */
    buildUpdate(locationId: string): Meeting {
        const meeting = this.meeting!;
        const trimmed = (value: string | undefined) => (value ?? '').trim();
        const data: MeetingData = {...this.data};
        for (const field of DATA_URL_FIELDS) data[field] = trimmed(data[field]);
        data.ftp_start_list_mask = trimmed(data.ftp_start_list_mask);
        data.ftp_result_list_mask = trimmed(data.ftp_result_list_mask);
        data.push_notification_channel = trimmed(data.push_notification_channel);
        data.sponsors = this.sponsors
            .map(s => ({name: trimmed(s.name), image_url: trimmed(s.image_url), website_url: trimmed(s.website_url)}))
            .filter(s => s.name || s.image_url || s.website_url);
        const layout: MeetingLayout = {...this.layout};
        for (const field of LAYOUT_URL_FIELDS) layout[field] = trimmed(layout[field]);
        layout.color_set = {};
        for (const field of COLOR_FIELDS) layout.color_set[field] = trimmed(this.colors[field]);

        return {
            ...meeting,
            iteration: iterationValue(this.iteration),
            date_start: this.dateStart,
            date_end: this.dateEnd,
            course: this.course || undefined,
            state: this.state,
            series: {_id: this.seriesId} as MeetingSeries,
            location: (locationId ? {_id: locationId} : undefined) as Location,
            subtitles: linesToList(this.subtitlesText),
            tags: linesToList(this.tagsText),
            warnings: linesToList(this.warningsText),
            unpublished: this.unpublished,
            data,
            layout,
        };
    }

    private async update() {
        const wasRejected = this.meeting!.isRejected();
        const locationId = await this.ensureLocation();
        const updated = await firstValueFrom(this.meetingService.updateMeeting(this.buildUpdate(locationId)));
        const impl = new MeetingImpl(updated);
        this.fillFrom(impl);
        this.message = {type: 'success', key: impl.isPending() && wasRejected ? 'MEETING_MANAGEMENT.RESUBMITTED' : 'MEETING_MANAGEMENT.SAVED'};
        this.meetingListService.reload();
        if (this.currentMeetingService.currentMeetingValue?.meet_id === impl.meet_id) {
            this.currentMeetingService.setCurrentMeeting(impl);
        }
    }

    /** Admins: approve, reject, or revoke an approval (= reject an approved meeting). */
    async decide(approval: 'APPROVED' | 'REJECTED') {
        const meeting = this.meeting!;
        this.saving = true;
        try {
            const note = this.reviewNote.trim();
            const updated = await firstValueFrom(this.meetingService.setApproval(meeting._id, note ? {approval, note} : {approval}));
            this.message = undefined;
            this.fillFrom(new MeetingImpl(updated));
            this.message = {type: 'success', key: approval === 'APPROVED' ? 'MEETING_MANAGEMENT.APPROVED_MESSAGE' : meeting.isApproved() ? 'MEETING_MANAGEMENT.REVOKED_MESSAGE' : 'MEETING_MANAGEMENT.REJECTED_MESSAGE'};
            this.meetingListService.reload();
        } catch (err) {
            this.fail(err, 'MEETING_MANAGEMENT.SAVE_FAILED');
        }
        this.saving = false;
    }

    /** First click arms the button, the second deletes. */
    async delete() {
        if (!this.confirmDelete) {
            this.confirmDelete = true;
            return;
        }
        this.confirmDelete = false;
        this.saving = true;
        try {
            await firstValueFrom(this.meetingService.deleteMeeting(this.meeting!._id));
            this.snackBar.openAndTranslate('MEETING_MANAGEMENT.DELETED');
            this.meetingListService.reload();
            await this.router.navigateByUrl(this.isAdmin ? '/meetings' : '/');
        } catch (err) {
            this.fail(err, 'MEETING_MANAGEMENT.DELETE_FAILED');
        }
        this.saving = false;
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

    /** A colour input needs #rrggbb; other stored values (e.g. names) show as black until changed. */
    colorPickerValue(value: string | undefined): string {
        return /^#[0-9a-fA-F]{6}$/.test(value ?? '') ? value! : '#000000';
    }

    private fail(err: unknown, key: string) {
        console.error(err);
        const detail = (err as {message?: unknown})?.message;
        this.message = {type: 'danger', key, detail: typeof detail === 'string' ? detail : undefined};
        this.snackBar.openAndTranslate(key);
    }
}
