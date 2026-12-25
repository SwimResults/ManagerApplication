import {inject, Injectable, InjectionToken} from '@angular/core';
import {BehaviorSubject, firstValueFrom, Observable, Subject, timeout, TimeoutError} from 'rxjs';
import {isDisplayWindow} from '../../display/functions/display-window.functions';

export type TimingAction = 'START' | 'time' | 'STOP';

/** One START, lane time or STOP on its way to SwimResults. */
export interface TimingRequest {
    id: string;
    meeting: string;
    /** When it happened (ms since 1970). */
    at: number;
    action: TimingAction;
    /** For the UI, e.g. "E3 H2 L4 50m". */
    description: string;
    /** Body without password and age, those are added when it is sent. */
    data: Record<string, unknown>;
    /** Only for failed ones: the answer of the server. */
    error?: string;
}

export interface TimingQueueStatus {
    /** Not sent yet, in order. */
    waiting: TimingRequest[];
    /** The server refused them; the user can send them again or remove them. */
    failed: TimingRequest[];
    /** The last attempt failed (no network, server not reachable). */
    offline: boolean;
    /** Messages wait and nothing will change by itself soon: offline, or live timing is switched off. */
    stuck: boolean;
}

export interface TimingResult {
    request: TimingRequest;
    outcome: 'sent' | 'refused' | 'offline';
    response: string;
}

export interface TimingQueueStore {
    load(): Promise<unknown>;
    save(content: {waiting: TimingRequest[], failed: TimingRequest[]}): void;
    /** Main keeps the computer awake while live timing is active. */
    setActive?(active: boolean): void;
}

/** Keeps the queue in a file of the main process (main.js). Null in the browser and in display windows. */
export const TIMING_QUEUE_STORE = new InjectionToken<TimingQueueStore | null>('TIMING_QUEUE_STORE', {
    providedIn: 'root',
    factory: () => {
        const electron = (window as any)?.process?.type ? (window as any).require('electron') : null;
        if (!electron || isDisplayWindow()) return null;
        return {
            load: () => electron.ipcRenderer.invoke('timing-queue:get'),
            save: content => electron.ipcRenderer.send('timing-queue:set', content),
            setActive: active => electron.ipcRenderer.send('live-timing:active', active),
        };
    }
});

const REQUEST_TIMEOUT_MS = 15_000;
const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000];
/** An unclear server error (500) is tried this often, so that one bad request can't block all others. */
const MAX_UNCLEAR_ATTEMPTS = 3;
/** Answers that say nothing about the request itself: not logged in, too slow, a service isn't reachable. */
const TEMPORARY_STATUS = [0, 401, 408, 425, 429, 502, 503, 504];

/**
 * Sends the live timing requests one after the other and keeps them until the server has them, also over a restart of
 * the app (docs/architecture.md, "Sending to SwimResults").
 */
@Injectable({providedIn: 'root'})
export class TimingQueueService {
    private store = inject(TIMING_QUEUE_STORE);

    private waiting: TimingRequest[] = [];
    private failed: TimingRequest[] = [];
    private offline = false;

    private active = false;
    private running = false;
    private loaded = !this.store;
    private wake: (() => void) | null = null;
    private sender?: (request: TimingRequest, age: number) => Observable<string>;

    private statusSubject = new BehaviorSubject<TimingQueueStatus>({waiting: [], failed: [], offline: false, stuck: false});
    readonly status = this.statusSubject.asObservable();

    private resultSubject = new Subject<TimingResult>();
    readonly result = this.resultSubject.asObservable();

    constructor() {
        this.store?.setActive?.(false); // after a reload live timing is off
        void this.load();
        window.addEventListener('online', () => this.retryNow());
    }

    /** How a request is sent; set once by ImportService. */
    connect(sender: (request: TimingRequest, age: number) => Observable<string>) {
        this.sender = sender;
    }

    /** Nothing is sent while live timing is switched off; waiting requests stay. */
    setActive(active: boolean) {
        this.active = active;
        this.store?.setActive?.(active);
        this.publish();
        this.retryNow();
    }

    add(request: Omit<TimingRequest, 'id' | 'at'>) {
        this.waiting.push({...request, id: crypto.randomUUID(), at: Date.now()});
        this.changed();
        void this.run();
    }

    /** Doesn't wait for the next attempt, e.g. because the network is back. */
    retryNow() {
        this.wake?.();
        void this.run();
    }

    sendFailedAgain() {
        // back to their place in time
        this.waiting = [...this.failed.map(({error, ...request}) => request), ...this.waiting].sort((a, b) => a.at - b.at);
        this.failed = [];
        this.changed();
        void this.run();
    }

    removeFailed() {
        this.failed = [];
        this.changed();
    }

    removeWaiting() {
        this.waiting = [];
        this.offline = false;
        this.changed();
        this.wake?.();
    }

    private async load() {
        if (!this.store) return;
        try {
            const content = await this.store.load() as Partial<TimingQueueStatus> | null;
            this.waiting = [...this.valid(content?.waiting), ...this.waiting];
            this.failed = [...this.valid(content?.failed), ...this.failed];
        } catch (error) {
            console.error('[TimingQueue] could not load the waiting times', error);
        }
        this.loaded = true;
        this.changed();
        void this.run();
    }

    private valid(list: unknown): TimingRequest[] {
        return Array.isArray(list)
            ? list.filter(r => r && typeof r.id === 'string' && typeof r.meeting === 'string' && Number.isFinite(r.at) && r.data)
            : [];
    }

    private async run() {
        if (this.running || !this.loaded || !this.sender) return;
        this.running = true;
        let attempt = 0;
        try {
            while (this.active && this.waiting.length > 0) {
                const request = this.waiting[0];
                const {outcome, response, unclear} = await this.send(request);
                if (!this.waiting.includes(request)) { // removed by the user meanwhile
                    attempt = 0;
                    continue;
                }

                attempt++;
                if (outcome === 'offline' && !(unclear && attempt >= MAX_UNCLEAR_ATTEMPTS)) {
                    if (attempt === 1) this.resultSubject.next({request, outcome, response});
                    this.offline = true;
                    this.publish();
                    await this.pause(RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length) - 1]);
                    continue;
                }

                attempt = 0;
                this.offline = false;
                this.waiting = this.waiting.filter(r => r !== request);
                if (outcome === 'sent') {
                    this.resultSubject.next({request, outcome, response});
                } else {
                    this.failed = [...this.failed, {...request, error: response}];
                    this.resultSubject.next({request, outcome: 'refused', response});
                }
                this.changed();
            }
        } finally {
            this.running = false;
        }
    }

    private async send(request: TimingRequest): Promise<{outcome: TimingResult['outcome'], response: string, unclear?: boolean}> {
        try {
            const age = Math.max(Date.now() - request.at, 0);
            const response = await firstValueFrom(this.sender!(request, age).pipe(timeout(REQUEST_TIMEOUT_MS)));
            // some errors are answered with status 200
            return {outcome: `${response}`.startsWith('ERROR') ? 'refused' : 'sent', response};
        } catch (error) {
            const response = describeError(error);
            if (error instanceof TimeoutError) return {outcome: 'offline', response};
            const status = (error as {status?: number} | null)?.status;
            if (typeof status !== 'number') return {outcome: 'offline', response, unclear: true};
            if (TEMPORARY_STATUS.includes(status)) return {outcome: 'offline', response};
            return status >= 500 ? {outcome: 'offline', response, unclear: true} : {outcome: 'refused', response};
        }
    }

    private pause(ms: number): Promise<void> {
        return new Promise(resolve => {
            const done = () => {
                clearTimeout(timer);
                this.wake = null;
                resolve();
            };
            const timer = setTimeout(done, ms);
            this.wake = done;
        });
    }

    private changed() {
        // not before the file was read, that would delete its content
        if (this.loaded) this.store?.save({waiting: this.waiting, failed: this.failed});
        this.publish();
    }

    private publish() {
        this.statusSubject.next({
            waiting: [...this.waiting],
            failed: [...this.failed],
            offline: this.offline,
            stuck: this.waiting.length > 0 && (this.offline || !this.active),
        });
    }
}

export function describeError(error: unknown): string {
    if (error && typeof error === 'object' && 'status' in error) {
        const httpError = error as {status: number, error?: unknown};
        const body = typeof httpError.error === 'string' && httpError.error ? `: ${httpError.error}` : '';
        return `HTTP ${httpError.status}${body}`;
    }
    return error instanceof Error ? error.message : String(error);
}
