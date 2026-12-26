import {fakeAsync, TestBed, tick} from '@angular/core/testing';
import {provideHttpClient, withXhr} from '@angular/common/http';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {BehaviorSubject} from 'rxjs';
import {MeetingImpl} from '@swimresults/angular';

import {ImportService, LiveTimingActivity} from './import.service';
import {CurrentMeetingService} from './current-meeting.service';
import {AlgeService} from './alge.service';
import {ConnectionState} from '../model/state.model';

describe('ImportService', () => {
    let service: ImportService;
    let http: HttpTestingController;
    let meeting: BehaviorSubject<MeetingImpl>;
    let activity: LiveTimingActivity[];

    beforeEach(() => {
        meeting = new BehaviorSubject({meet_id: 'T26'} as MeetingImpl);
        TestBed.configureTestingModule({
            providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), {provide: CurrentMeetingService, useValue: {currentMeeting: meeting}}]
        });
        service = TestBed.inject(ImportService);
        http = TestBed.inject(HttpTestingController);
        spyOn(service as any, 'playImportSound');
        activity = [];
        service.activity.subscribe(a => activity.push(a));
        service.saveConfig({apiUrl: 'https://test/', password: 'pw'} as any);
    });

    /** Answers the next request and returns its body (without age). */
    function next(status = 200, meet = 'T26') {
        tick();
        const request = http.expectOne(`https://test/import/v1/alge/meet/${meet}`);
        const {age, ...body} = request.request.body;
        expect(age).toBeGreaterThanOrEqual(0);
        request.flush(status === 200 ? 'OK' : 'ERROR', {status, statusText: 's'});
        tick();
        return body;
    }

    it('sends event and heat with every time and STOP', fakeAsync(() => {
        service.setLiveTimingActive(true);
        service.startHeat(3, 2);
        service.laneTime(4, 305600, 50, false);
        service.laneTime(4, 634500, 100, true);
        service.stopHeat();
        expect(next()).toEqual({password: 'pw', action: 'START', event: 3, heat: 2});
        expect(next()).toEqual({password: 'pw', action: 'time', event: 3, heat: 2, lane: 4, time: 305600, meter: 50, finished: ''});
        expect(next()).toEqual({password: 'pw', action: 'time', event: 3, heat: 2, lane: 4, time: 634500, meter: 100, finished: 'yes'});
        expect(next()).toEqual({password: 'pw', action: 'STOP', event: 3, heat: 2});
        expect(activity.map(a => [a.action, a.ok])).toEqual([['START', true], ['time', true], ['time', true], ['STOP', true]]);
        http.verify();
    }));

    it('prefers the heat given with a time, and knows the heat if live timing is switched on later', fakeAsync(() => {
        service.startHeat(3, 2);
        service.setLiveTimingActive(true);
        service.laneTime(1, 300000, 50, false);
        service.laneTime(1, 300000, 50, false, {event: 3, heat: 3});
        service.laneTime(1, 300000, 50, false, {event: 0, heat: 0});
        expect(next().heat).toBe(2);
        expect(next().heat).toBe(3);
        expect(next().heat).toBe(2);
    }));

    it('leaves the heat to the server if it is unknown or belongs to another meeting', fakeAsync(() => {
        service.setLiveTimingActive(true);
        service.stopHeat(0, 0);
        expect(next()).toEqual({password: 'pw', action: 'STOP'});
        service.startHeat(3, 2);
        next();
        meeting.next({meet_id: 'OTHER'} as MeetingImpl);
        service.laneTime(1, 300000, 50, false);
        expect(next(200, 'OTHER').heat).toBeUndefined();
    }));

    it('sends waiting times to the meeting they were taken in', fakeAsync(() => {
        service.setLiveTimingActive(true);
        service.startHeat(3, 2);
        next(503);
        meeting.next({meet_id: 'OTHER'} as MeetingImpl);
        tick(1_000);
        expect(next(200, 'T26').heat).toBe(2);
    }));

    it('collects nothing while live timing is off or no meeting is selected', fakeAsync(() => {
        service.startHeat(3, 2);
        meeting.next({} as MeetingImpl);
        service.setLiveTimingActive(true);
        service.startHeat(3, 2);
        tick();
        http.verify();
        expect(activity.map(a => a.ok)).toEqual([false, false]);
    }));

    it('stays connected if a time is refused, and is disconnected without the server', fakeAsync(() => {
        let state: unknown;
        service.srState.subscribe(s => state = s);
        service.setLiveTimingActive(true);
        service.laneTime(8, 300000, 50, false);
        next(422);
        expect(state).toBe('OK');
        service.laneTime(1, 300000, 50, false);
        next(503);
        expect(state).toBe(ConnectionState.DISCONNECTED);
        tick(1_000);
        next();
        expect(state).toBe('OK');
    }));

    it('ALGE: STOP belongs to the heat that was started, even if the next one is already announced', fakeAsync(() => {
        const alge = TestBed.inject(AlgeService);
        service.setLiveTimingActive(true);
        const feed = (...lines: string[]) => lines.forEach(line => alge.processUdpMessage(line));
        feed('Event\tEventName\t3', 'Heat\tHeatNumber\t2', 'Time\t0\tRunningTime\t0', 'Heat\tHeatNumber\t3',
            'Time\t1\tLaneTime\t305600\t-\t-\t-\t1\t-\t50.0', 'Time\t0\tReady');
        expect(next()).toEqual(jasmine.objectContaining({action: 'START', heat: 2}));
        expect(next()).toEqual(jasmine.objectContaining({action: 'time', heat: 2}));
        expect(next()).toEqual(jasmine.objectContaining({action: 'STOP', heat: 2}));
        tick(1_000); // ALGE connection check
    }));
});
