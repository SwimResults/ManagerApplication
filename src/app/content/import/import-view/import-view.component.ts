import {Component, inject, OnDestroy, ChangeDetectionStrategy} from '@angular/core';
import {ImportToolComponent} from './import-tool/import-tool.component';
import {CurrentMeetingService} from '../../../core/service/current-meeting.service';
import {Subscription} from 'rxjs';
import {MeetingImpl} from '@swimresults/angular';
import {TranslatePipe} from '@ngx-translate/core';

@Component({
    selector: 'app-import-view',
    imports: [
        ImportToolComponent,
        TranslatePipe
    ],
    templateUrl: './import-view.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './import-view.component.scss'
})
export class ImportViewComponent implements OnDestroy {
    private currentMeetingService = inject(CurrentMeetingService);

    private meetingSubscription: Subscription;

    meeting: MeetingImpl = {} as MeetingImpl;

    constructor() {
        this.meetingSubscription = this.currentMeetingService.currentMeeting.subscribe(meeting => {
            this.meeting = meeting;
        })
    }

    ngOnDestroy() {
        this.meetingSubscription.unsubscribe();
    }

}
