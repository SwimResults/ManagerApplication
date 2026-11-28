import {Component, inject, OnInit} from '@angular/core';
import {MatIcon} from '@angular/material/icon';
import {MatTooltip} from '@angular/material/tooltip';
import {TranslatePipe} from '@ngx-translate/core';
import {FormsModule} from '@angular/forms';
import {CurrentMeetingService} from '../../core/service/current-meeting.service';
import {AuthService} from '../../core/service/auth.service';
import {IsAuthedDirective} from '../../core/directive/is-authed.directive';
import {OAuthService} from 'angular-oauth2-oidc';
import {MeetingService, MeetingImpl} from '@swimresults/angular';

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
    styleUrl: './header.component.scss'
})
export class HeaderComponent implements OnInit {
    private meetingService = inject(MeetingService);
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
        this.meetingService.getMeetings().subscribe(meetings => {
            this.meetings = meetings.map(m => new MeetingImpl(m));

            let current = window.localStorage.getItem("currentMeeting");
            if (current) {
                console.log("searching for meeting:", current)
                let meeting = this.meetings.find(m => m.meet_id == current);

                if (meeting) {
                    this.selectedMeeting = meeting;
                    this.currentMeetingService.setCurrentMeeting(meeting);
                }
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
