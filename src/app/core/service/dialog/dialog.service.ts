import {inject, Injectable, OnDestroy} from '@angular/core';
import {MatDialog} from '@angular/material/dialog';
import {
    IncidentEditDialogComponent, IncidentEditDialogData
} from '../../../content/dialog/incident/incident-edit-dialog/incident-edit-dialog.component';
import {CurrentMeetingService} from '../current-meeting.service';
import {Observable, Subject, Subscription} from 'rxjs';
import {
    ReleaseNotesDialogComponent,
    ReleaseNotesDialogData
} from '../../../content/dialog/release-notes/release-notes-dialog.component';
import {
    HeatUpdateTimeDialogComponent,
    HeatUpdateTimeDialogData
} from '../../../content/dialog/heat/heat-update-time-dialog/heat-update-time-dialog.component';
import {Incident, IncidentImpl, MeetingImpl, Heat} from '@swimresults/angular';

@Injectable({
    providedIn: 'root'
})
export class DialogService implements OnDestroy {
    private currentMeetingService = inject(CurrentMeetingService);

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
