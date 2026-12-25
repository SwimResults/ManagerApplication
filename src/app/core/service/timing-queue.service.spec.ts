import {fakeAsync, flush, TestBed, tick} from '@angular/core/testing';
import {HttpErrorResponse} from '@angular/common/http';
import {NEVER, Observable, of, throwError} from 'rxjs';
import {TIMING_QUEUE_STORE, TimingQueueService, TimingQueueStatus, TimingQueueStore, TimingRequest, TimingResult} from './timing-queue.service';

describe('TimingQueueService', () => {
    let file: any;
    let sent: {description: string, age: number, meeting: string}[];
    let answer: (request: TimingRequest) => Observable<string>;
    let results: TimingResult[];
    let status: TimingQueueStatus;

    const http = (code: number, text = '') => throwError(() => new HttpErrorResponse({status: code, error: text}));

    /** Like starting the app: a new service that reads what is on the disk. */
    function start(active = true): TimingQueueService {
        TestBed.resetTestingModule();
        const store: TimingQueueStore = {
            load: () => Promise.resolve(file ? JSON.parse(JSON.stringify(file)) : null),
            save: content => file = JSON.parse(JSON.stringify(content)),
        };
        TestBed.configureTestingModule({providers: [{provide: TIMING_QUEUE_STORE, useValue: store}]});
        const queue = TestBed.inject(TimingQueueService);
        queue.result.subscribe(r => results.push(r));
        queue.status.subscribe(s => status = s);
        queue.connect((request, age) => {
            sent.push({description: request.description, age, meeting: request.meeting});
            return answer(request);
        });
        queue.setActive(active);
        return queue;
    }

    const add = (queue: TimingQueueService, ...descriptions: string[]) =>
        descriptions.forEach(description => queue.add({meeting: 'T26', action: 'time', description, data: {}}));
    const names = () => sent.map(s => s.description);

    beforeEach(() => {
        file = null;
        sent = [];
        results = [];
        answer = () => of('OK');
    });

    it('sends one after the other, in order', fakeAsync(() => {
        const queue = start();
        tick();
        let finish: (() => void)[] = [];
        answer = () => new Observable(o => { finish.push(() => { o.next('OK'); o.complete(); }); });
        add(queue, 'START', 'L1', 'L2');
        tick();
        expect(names()).toEqual(['START']);
        finish[0]();
        tick();
        expect(names()).toEqual(['START', 'L1']);
        finish[1]();
        tick();
        finish[2]();
        tick();
        expect(names()).toEqual(['START', 'L1', 'L2']);
        expect(file.waiting).toEqual([]);
    }));

    it('keeps everything during an outage and sends it in order with its age', fakeAsync(() => {
        const queue = start();
        tick();
        answer = () => http(0);
        add(queue, 'START');
        tick(30_000);
        add(queue, 'L1', 'L2');
        tick(30_000);
        expect(results.map(r => r.outcome)).toEqual(['offline']); // reported once
        expect(status.stuck).toBeTrue();
        expect(file.waiting.length).toBe(3);

        sent = [];
        answer = () => of('OK');
        tick(10_000);
        expect(names()).toEqual(['START', 'L1', 'L2']);
        expect(sent[0].age).toBeGreaterThanOrEqual(60_000);
        expect(sent[1].age).toBeLessThan(sent[0].age);
        expect(status.stuck).toBeFalse();
        expect(file.waiting).toEqual([]);
    }));

    it('waits without limit while services are not reachable', fakeAsync(() => {
        const queue = start();
        tick();
        for (const code of [503, 502, 401]) {
            answer = () => http(code);
            add(queue, 'L' + code);
            tick(20 * 60_000);
        }
        expect(status.waiting.length).toBe(3);
        expect(status.failed.length).toBe(0);
        queue.setActive(false);
        flush();
    }));

    it('survives closing the app; nothing is sent before live timing is started again', fakeAsync(() => {
        let queue = start();
        tick();
        answer = () => http(0);
        add(queue, 'START', 'L1');
        tick(5_000);
        queue.setActive(false);
        flush();

        answer = () => of('OK');
        sent = [];
        queue = start(false);
        add(queue, 'L2'); // before the file is read
        tick(60_000);
        expect(names()).toEqual([]);
        expect(status.waiting.map(r => r.description)).toEqual(['START', 'L1', 'L2']);
        expect(status.stuck).toBeTrue();

        queue.setActive(true);
        tick();
        expect(names()).toEqual(['START', 'L1', 'L2']);
    }));

    it('starts empty if the file is unusable', fakeAsync(() => {
        file = {waiting: [{foo: 1}, null], failed: 'x'};
        const queue = start();
        tick();
        add(queue, 'L1');
        tick();
        expect(names()).toEqual(['L1']);
    }));

    it('puts refused requests aside, the others are not held up', fakeAsync(() => {
        const queue = start();
        tick();
        answer = r => r.description === 'empty lane' ? http(422, 'not possible') : of('OK');
        add(queue, 'L1', 'empty lane', 'L2');
        tick();
        expect(names()).toEqual(['L1', 'empty lane', 'L2']);
        expect(status.failed.map(r => [r.description, r.error])).toEqual([['empty lane', 'HTTP 422: not possible']]);
        expect(file.failed.length).toBe(1);

        answer = () => of('OK');
        queue.sendFailedAgain();
        tick();
        expect(names().at(-1)).toBe('empty lane');
        expect(status.failed).toEqual([]);
    }));

    it('tries an unclear server error three times, then goes on', fakeAsync(() => {
        const queue = start();
        tick();
        answer = r => r.description === 'bad' ? http(500) : of('OK');
        add(queue, 'bad', 'L1');
        tick(10_000);
        expect(names()).toEqual(['bad', 'bad', 'bad', 'L1']);
        expect(status.failed.length).toBe(1);
        expect(status.waiting.length).toBe(0);
    }));

    it('treats an ERROR answer with status 200 as refused', fakeAsync(() => {
        const queue = start();
        tick();
        answer = () => of('ERROR: Unbekannte Aktion');
        add(queue, 'L1');
        tick();
        expect(status.failed.length).toBe(1);
    }));

    it('gives up a request without any answer and tries it again', fakeAsync(() => {
        const queue = start();
        tick();
        answer = () => NEVER;
        add(queue, 'L1');
        tick(15_000);
        answer = () => of('OK');
        tick(1_000);
        expect(names()).toEqual(['L1', 'L1']);
        expect(status.waiting).toEqual([]);
    }));

    it('tries at once when the network is back', fakeAsync(() => {
        const queue = start();
        tick();
        answer = () => http(0);
        add(queue, 'L1');
        tick(20_000);
        answer = () => of('OK');
        window.dispatchEvent(new Event('online'));
        tick();
        expect(status.waiting).toEqual([]);
        flush();
    }));

    it('removes waiting requests, also while one is being sent', fakeAsync(() => {
        const queue = start();
        tick();
        answer = () => NEVER;
        add(queue, 'L1', 'L2');
        tick();
        queue.removeWaiting();
        tick(15_000);
        answer = () => of('OK');
        add(queue, 'L3');
        tick();
        expect(names()).toEqual(['L1', 'L3']);
        expect(file.waiting).toEqual([]);
    }));

    it('tells main whether live timing is active, off at the start', () => {
        const active: boolean[] = [];
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({providers: [{provide: TIMING_QUEUE_STORE, useValue: {
            load: () => Promise.resolve(null), save: () => undefined, setActive: (a: boolean) => active.push(a)
        }}]});
        const service = TestBed.inject(TimingQueueService);
        service.setActive(true);
        service.setActive(false);
        expect(active).toEqual([false, true, false]);
    });
});
