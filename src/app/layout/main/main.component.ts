import {Component, inject, OnDestroy, ChangeDetectionStrategy} from '@angular/core';
import {Subscription} from 'rxjs';
import {CurrentMeetingService} from '../../core/service/current-meeting.service';
import {MatIcon} from '@angular/material/icon';
import {MeetingImpl} from '@swimresults/angular';
import {TranslatePipe} from '@ngx-translate/core';

@Component({
  selector: 'app-main',
    imports: [
        MatIcon,
        TranslatePipe
    ],
  templateUrl: './main.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './main.component.scss'
})
export class MainComponent implements OnDestroy {
    private currentMeetingService = inject(CurrentMeetingService)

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
