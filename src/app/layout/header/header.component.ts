import {Component, inject, OnInit, ChangeDetectionStrategy} from '@angular/core';
import {MatIcon} from '@angular/material/icon';
import {MatTooltip} from '@angular/material/tooltip';
import {TranslatePipe} from '@ngx-translate/core';
import {FormsModule} from '@angular/forms';
import {CurrentMeetingService} from '../../core/service/current-meeting.service';
import {AuthService} from '../../core/service/auth.service';
import {IsAuthedDirective} from '../../core/directive/is-authed.directive';
import {OAuthService} from 'angular-oauth2-oidc';
import {MeetingImpl} from '@swimresults/angular';
import {MeetingListService} from '../../core/service/meeting-list.service';

@Component({
    selector: 'app-header',
    imports: [
        MatIcon,
        MatTooltip,
        TranslatePipe,
        FormsModule,
        IsAuthedDirective,
    ],
    templateUrl: './header.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './header.component.scss'
})
export class HeaderComponent implements OnInit {
    private meetingListService = inject(MeetingListService);
    private currentMeetingService = inject(CurrentMeetingService);
    private authService = inject(AuthService)
    private oAuthService = inject(OAuthService);

    meetings: MeetingImpl[] = [];

    selectedMeeting?: MeetingImpl;

    kcUser: any;

    constructor() {
        this.authService.isAuthenticated.subscribe(isAuthed => {
            if (isAuthed) {
                this.kcUser = this.oAuthService.getIdentityClaims();
            }
        })
    }

    ngOnInit() {
        // the list reloads after login and after meetings are created or edited: keep the selection by meet_id
        this.meetingListService.meetings.subscribe(meetings => {
            this.meetings = meetings;

            const current = this.currentMeetingService.currentMeetingValue?.meet_id || window.localStorage.getItem("currentMeeting");
            const meeting = current ? this.meetings.find(m => m.meet_id == current) : undefined;
            if (meeting) {
                this.selectedMeeting = meeting;
                this.currentMeetingService.setCurrentMeeting(meeting);
            }
        });
    }

    meetingSelectionChange(meeting: MeetingImpl) {
        this.selectedMeeting = meeting;
        this.currentMeetingService.setCurrentMeeting(meeting, true);
    }

    startLogin() {
        this.authService.login();
    }

    startLogout() {
        this.authService.logout();
    }
}
