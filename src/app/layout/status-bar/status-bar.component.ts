import {Component, inject, OnDestroy, ChangeDetectionStrategy} from '@angular/core';
import {StatusBarElementComponent, StatusBarStatus} from '../status-bar-element/status-bar-element.component';
import {Subscription} from 'rxjs';
import {ConnectionState} from '../../core/model/state.model';
import {AlgeService} from '../../core/service/alge.service';
import {ImportService} from '../../core/service/import.service';
import {TimingQueueService, TimingQueueStatus} from '../../core/service/timing-queue.service';
import {CurrentMeetingService} from '../../core/service/current-meeting.service';
import {OmegaService} from '../../core/service/omega.service';
import {ElectronService} from '../../core/service/electron.service';
import {MeetingImpl} from '@swimresults/angular';
import {TranslatePipe} from '@ngx-translate/core';
import {ReleaseNotesService} from '../../core/release-notes/release-notes.service';

@Component({
    selector: 'app-status-bar',
    imports: [
        StatusBarElementComponent,
        TranslatePipe
    ],
    templateUrl: './status-bar.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './status-bar.component.scss'
})
export class StatusBarComponent implements OnDestroy {
    private algeService = inject(AlgeService);
    private omegaService = inject(OmegaService)
    private importService = inject(ImportService)
    private timingQueue = inject(TimingQueueService)
    private currentMeetingService = inject(CurrentMeetingService)
    private electronService = inject(ElectronService)
    private releaseNotes = inject(ReleaseNotesService)

    algeStateSubscription: Subscription;
    omegaStateSubscription: Subscription;
    srStateSubscription: Subscription;
    meetingSubscription: Subscription;

    algeState: ConnectionState = ConnectionState.DISCONNECTED;
    omegaState: ConnectionState = ConnectionState.DISCONNECTED;
    srState: ConnectionState | string = ConnectionState.DISCONNECTED;
    queue: TimingQueueStatus = {waiting: [], failed: [], offline: false, stuck: false};
    meeting?: MeetingImpl
    appVersion: string = '...';

    constructor() {
        this.algeStateSubscription = this.algeService.algeState.subscribe(algeState => this.algeState = algeState);
        this.omegaStateSubscription = this.omegaService.omegaState.subscribe(omegaState => this.omegaState = omegaState);
        this.srStateSubscription = this.importService.srState.subscribe(srState => this.srState = srState);
        this.srStateSubscription.add(this.timingQueue.status.subscribe(queue => this.queue = queue));
        this.meetingSubscription = this.currentMeetingService.currentMeeting.subscribe(meeting => this.meeting = meeting);

        this.loadAppVersion();
    }

    ngOnDestroy() {
        this.algeStateSubscription.unsubscribe();
        this.omegaStateSubscription.unsubscribe();
        this.srStateSubscription.unsubscribe();
        this.meetingSubscription.unsubscribe();
    }

    getAlgeState(): StatusBarStatus {
        switch (this.algeState) {
            case ConnectionState.DISCONNECTED:
                return StatusBarStatus.ERROR;
            case ConnectionState.CONNECTED:
                return StatusBarStatus.SUCCESS
            case ConnectionState.ERROR:
                return StatusBarStatus.ERROR;
            default:
                return StatusBarStatus.UNKNOWN;
        }
    }

    getOmegaState(): StatusBarStatus {
        switch (this.omegaState) {
            case ConnectionState.DISCONNECTED:
                return StatusBarStatus.ERROR;
            case ConnectionState.CONNECTED:
                return StatusBarStatus.SUCCESS
            case ConnectionState.ERROR:
                return StatusBarStatus.ERROR;
            default:
                return StatusBarStatus.UNKNOWN;
        }
    }

    getSrState(): StatusBarStatus {
        switch (this.srState) {
            case ConnectionState.DISCONNECTED:
                return StatusBarStatus.WARNING;
            case ConnectionState.CONNECTED:
                return StatusBarStatus.SUCCESS
            case ConnectionState.ERROR:
                return StatusBarStatus.ERROR;
            case "OK":
                return StatusBarStatus.SUCCESS;
            default:
                return StatusBarStatus.UNKNOWN;
        }
    }

    openReleaseNotes() {
        void this.releaseNotes.openHistory();
    }

    private async loadAppVersion() {
        this.appVersion = await this.electronService.getAppVersion();
    }

    protected readonly StatusBarStatus = StatusBarStatus;
}
