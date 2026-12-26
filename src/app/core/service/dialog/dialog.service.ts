import {inject, Injectable, OnDestroy} from '@angular/core';
import {MatDialog} from '@angular/material/dialog';
import {
    IncidentEditDialogComponent, IncidentEditDialogData
} from '../../../content/dialog/incident/incident-edit-dialog/incident-edit-dialog.component';
import {CurrentMeetingService} from '../current-meeting.service';
import {filter, Observable, Subject, Subscription, tap} from 'rxjs';
import {TranslateService} from '@ngx-translate/core';
import {SnackBarService} from '../ui/snack-bar.service';
import {ResultCorrection} from '../result-correction.service';
import {ResultEditDialogComponent, ResultEditDialogData} from '../../../content/dialog/start/result-edit-dialog/result-edit-dialog.component';
import {
    ReleaseNotesDialogComponent,
    ReleaseNotesDialogData
} from '../../../content/dialog/release-notes/release-notes-dialog.component';
import {
    HeatUpdateTimeDialogComponent,
    HeatUpdateTimeDialogData
} from '../../../content/dialog/heat/heat-update-time-dialog/heat-update-time-dialog.component';
import {Incident, IncidentImpl, MeetingImpl, Heat, Start} from '@swimresults/angular';

@Injectable({
    providedIn: 'root'
})
export class DialogService implements OnDestroy {
    private currentMeetingService = inject(CurrentMeetingService);
    private snackBarService = inject(SnackBarService);
    private translateService = inject(TranslateService);

    private meetingSubscription: Subscription;

    meeting: MeetingImpl = {} as MeetingImpl;


    constructor(
        private dialog: MatDialog,
    ) {
        this.meetingSubscription = this.currentMeetingService.currentMeeting.subscribe(meeting => {
            this.meeting = meeting;
        })
    }

    ngOnDestroy() {
        this.meetingSubscription.unsubscribe();
    }

    openIncidentEditDialog(incident?: IncidentImpl, eventSubject?: Subject<Incident>) {
        const dialogRef = this.dialog.open(IncidentEditDialogComponent, {
            width: '95%',
            maxWidth: '950px',
            data: {
                incident: incident,
                meeting: this.meeting
            } as IncidentEditDialogData
        })

        dialogRef.afterClosed().subscribe(result => {
            if (result) {
                eventSubject?.next(result);
            }
        });
    }

    openHeatTimeUpdateDialog(heat: Heat, eventSubject?: Subject<Heat>) {
        const dialogRef = this.dialog.open(HeatUpdateTimeDialogComponent, {
            width: '50%',
            maxWidth: '400px',
            data: {
                heat: heat
            } as HeatUpdateTimeDialogData
        })

        dialogRef.afterClosed().subscribe(result => {
            if (result) {
                eventSubject?.next(result);
            }
        });
    }

    /** Corrects the result of a start; `starts` are all starts of its event. Emits after a change only. */
    openResultEditDialog(start: Start, starts: Start[]): Observable<ResultCorrection> {
        return this.dialog.open<ResultEditDialogComponent, ResultEditDialogData, ResultCorrection>(ResultEditDialogComponent, {
            width: '95%',
            maxWidth: '560px',
            data: {start, starts}
        }).afterClosed().pipe(
            filter(correction => correction !== undefined),
            tap(correction => this.snackBarService.open(
                this.translateService.instant('RESULT_EDIT.SAVED.' + correction.places.toUpperCase())))
        );
    }

    /** Release notes (after an update or from the status bar); emits once when closed. */
    openReleaseNotes(data: ReleaseNotesDialogData): Observable<void> {
        return this.dialog.open(ReleaseNotesDialogComponent, {
            width: '95%',
            maxWidth: '640px',
            maxHeight: '85vh',
            autoFocus: false,
            data
        }).afterClosed();
    }
}
