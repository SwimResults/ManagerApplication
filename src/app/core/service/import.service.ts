import {inject, Injectable, OnDestroy} from '@angular/core';
import {BehaviorSubject, Observable, Subject, Subscription, throwError} from 'rxjs';
import {ImportConfig} from '../model/import-config.model';
import {ConnectionState} from '../model/state.model';
import {HttpClient} from '@angular/common/http';
import {CurrentMeetingService} from './current-meeting.service';
import {MeetingImpl} from '@swimresults/angular';
import {formatAlgeTime} from '../function/manual-timing.functions';
import {describeError, TimingAction, TimingQueueService, TimingResult} from './timing-queue.service';

export interface TimedHeat {
    event: number;
    heat: number;
}

/** One request sent to the live-timing endpoint, for activity logs in the UI. */
export interface LiveTimingActivity {
    time: Date;
    action: 'START' | 'time' | 'STOP' | 'PING';
    description: string;
    ok: boolean;
    response: string;
}

@Injectable({
    providedIn: 'root',
})
export class ImportService implements OnDestroy {
    private audioContext: AudioContext | null = null;
    private configSubject = new BehaviorSubject<ImportConfig>({
        apiUrl: "https://api.swimresults.de/",
        password: ""
    } as ImportConfig);
    public config = this.configSubject.asObservable();

    private currentMeetingService = inject(CurrentMeetingService)
    private queue = inject(TimingQueueService);

    /** The heat that was started last in the current meeting. */
    private startedHeat?: TimedHeat;

    private liveTimingActiveSubject = new BehaviorSubject<boolean>(false);
    public liveTimingActive = this.liveTimingActiveSubject.asObservable();

    private srStateSubject = new BehaviorSubject<ConnectionState | string>(ConnectionState.DISCONNECTED);
    public srState = this.srStateSubject.asObservable();

    private activitySubject = new Subject<LiveTimingActivity>();
    public activity = this.activitySubject.asObservable();

    currentMeeting?: MeetingImpl;

    meetingSubscription: Subscription;

    constructor(
        private httpClient: HttpClient
    ) {
        this.queue.connect((request, age) => this.post(this.liveTimingUrl(request.meeting),
            {password: this.configSubject.value.password, ...request.data, age}));
        this.meetingSubscription = this.currentMeetingService.currentMeeting.subscribe(meeting => {
            if (meeting?.meet_id !== this.currentMeeting?.meet_id) this.startedHeat = undefined;
            this.currentMeeting = meeting;
        });
        this.meetingSubscription.add(this.queue.result.subscribe(result => this.onQueueResult(result)));
    }

    ngOnDestroy() {
        this.meetingSubscription.unsubscribe();
    }

    saveConfig(config: ImportConfig) {
        this.configSubject.next(config);
    }

    setLiveTimingActive(active: boolean) {
        this.liveTimingActiveSubject.next(active);
        this.queue.setActive(active);
    }

    log(msg: string) {
        console.log(msg);
    }

    private liveTimingUrl(meeting: string): string {
        return this.configSubject.value.apiUrl + "import/v1/alge/meet/" + meeting;
    }

    post(url: string, data: any): Observable<any> {
        return this.httpClient.post(url, data, {responseType: "text"});
    }

    sendData(data: any): Observable<string> {
        if (this.liveTimingActiveSubject.value) {
            if (this.currentMeeting) {
                return this.post(this.liveTimingUrl(this.currentMeeting.meet_id!), data);
            } else {
                console.log("no meeting selected for live timing");
                return throwError(() => new Error("live timing has no meeting."));
            }
        } else {
            console.log("blocked sending because of inactive live timing");
            return throwError(() => new Error("live timing is not active."));
        }
    }

    private playImportSound(kind: 'start' | 'lane' | 'stop') {
        if (typeof window === 'undefined') {
            return;
        }

        const AudioContextCtor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioContextCtor) {
            return;
        }

        if (!this.audioContext) {
            this.audioContext = new AudioContextCtor();
        }

        const context = this.audioContext;
        if (context.state === 'suspended') {
            context.resume().catch(() => undefined);
        }

        const frequencies: Record<'start' | 'lane' | 'stop', number> = {
            start: 880,
            lane: 660,
            stop: 520
        };

        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const now = context.currentTime;

        oscillator.type = 'sine';
        oscillator.frequency.value = frequencies[kind];
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.18, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(now);
        oscillator.stop(now + 0.16);
        oscillator.onended = () => {
            oscillator.disconnect();
            gain.disconnect();
        };
    }


    startHeat(event: number, heat: number) {
        this.log(`start heat: E: ${event} H: ${heat}`);
        this.playImportSound('start');

        this.startedHeat = event > 0 && heat > 0 ? {event, heat} : undefined;
        this.push('START', `E${event} H${heat}`, {event, heat});
    }

    /** `heat`: the heat of this time; without it, it belongs to the heat that was started last. */
    laneTime(lane: number, time: number, meter: number, done: boolean, heat?: TimedHeat) {
        let doneString = done ? "yes" : "";
        this.log(`lane time (${lane}): ${time} ${meter}m ${doneString}`)
        this.playImportSound('lane');

        const timedHeat = this.knownHeat(heat);
        this.push('time', `${heatText(timedHeat)}L${lane} ${meter}m ${formatAlgeTime(time)}${done ? ' (finished)' : ''}`,
            {...timedHeat, lane, time, meter, finished: doneString});
    }

    /** Without event and heat it's the heat that was started last. */
    stopHeat(event?: number, heat?: number) {
        this.log(`stop heat: E: ${event} H: ${heat}`)
        this.playImportSound('stop');

        const timedHeat = this.knownHeat(event && heat ? {event, heat} : undefined);
        this.push('STOP', heatText(timedHeat).trim(), {...timedHeat});
    }

    sendPing() {
        this.sendData({'action': 'PING'}).subscribe({
            next: value => {
                this.srStateSubject.next(value);
                this.emitActivity('PING', '', true, value);
                this.queue.retryNow(); // the server is reachable
            },
            error: error => {
                this.srStateSubject.next(ConnectionState.DISCONNECTED);
                this.emitActivity('PING', '', false, describeError(error));
            }
        });
    }

    /** The given heat, else the one started last. Undefined if neither is known, then the server decides. */
    private knownHeat(heat?: TimedHeat): TimedHeat | undefined {
        return heat && heat.event > 0 && heat.heat > 0 ? {event: heat.event, heat: heat.heat} : this.startedHeat;
    }

    /** Hands a request to the queue, which sends it in order and keeps it if the server can't be reached. */
    private push(action: TimingAction, description: string, data: Record<string, unknown>) {
        const problem = !this.liveTimingActiveSubject.value ? 'live timing is not active.'
            : !this.currentMeeting?.meet_id ? 'live timing has no meeting.' : null;
        if (problem) {
            this.srStateSubject.next(ConnectionState.DISCONNECTED);
            this.emitActivity(action, description, false, problem);
            return;
        }
        this.queue.add({meeting: this.currentMeeting!.meet_id!, action, description, data: {action, ...data}});
    }

    private onQueueResult({request, outcome, response}: TimingResult) {
        // a refused request was answered, so the server is connected
        this.srStateSubject.next(outcome === 'offline' ? ConnectionState.DISCONNECTED : 'OK');
        this.emitActivity(request.action, request.description, outcome === 'sent', response);
        if (outcome !== 'sent') {
            console.error(`[ImportService] ${request.action} ${request.description} of ${request.meeting}: ${outcome}, ${response}`);
        }
    }

    private emitActivity(action: LiveTimingActivity['action'], description: string, ok: boolean, response: string) {
        this.activitySubject.next({time: new Date(), action, description, ok, response});
    }
}

function heatText(heat?: TimedHeat): string {
    return heat ? `E${heat.event} H${heat.heat} ` : '';
}
