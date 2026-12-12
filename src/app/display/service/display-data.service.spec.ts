import {TestBed} from '@angular/core/testing';
import {Observable, of, Subject} from 'rxjs';
import {EventHeatInfo, EventService, HeatService, LiveService, LiveStatus, MeetingEvent, MeetingImpl, Start, StartService} from '@swimresults/angular';
import {DisplayDataService, isDisplayUrl, toMeetingStatus} from './display-data.service';
import {DisplayModelService} from './display-model.service';
import {DISPLAY_CONFIG_STORAGE_KEY, DisplayConfigService} from './display-config.service';
import {CurrentMeetingService} from '../../core/service/current-meeting.service';
import {createEmptyCompetitor, createEmptyCurrentHeat, TimingStateService} from '../../core/service/timing-state.service';
import {State} from '../../core/model/state.model';
import {DisplayModel} from '../model/display-model';

const EVENTS = [
  {number: 1, distance: 100, style: {name: 'FREESTYLE'}, final: {}},
  {number: 2, distance: 50, style: {name: 'BACKSTROKE'}, final: {}},
  {number: 3, distance: 200, style: {name: 'MEDLEY'}, final: {}},
] as MeetingEvent[];
const HEAT_COUNTS: Record<number, number> = {1: 2, 2: 0, 3: 1};

function start(lane: number, name: string): Start {
  return {_id: `${lane}`, lane, athlete_name: name, athlete_team_name: 'SC Aue', heat_number: 1, results: []} as unknown as Start;
}

describe('DisplayDataService', () => {
  let service: DisplayDataService;
  let timing: TimingStateService;
  let meetingService: CurrentMeetingService;
  let model: DisplayModel;
  let startRequests: Map<string, Subject<Start[]>>;
  let liveStatus: LiveStatus;

  beforeEach(() => {
    startRequests = new Map();
    liveStatus = {type: 'HEAT'} as LiveStatus;
    const startService = {
      getStartsByMeetingAndEventAndHeat: (_m: string, event: number, heat: number): Observable<Start[]> => {
        const subject = new Subject<Start[]>();
        startRequests.set(`${event}/${heat}`, subject);
        return subject;
      }
    };
    const eventService = {
      getEventsByMeeting: () => of(EVENTS),
      getEventByMeetingAndNumber: (_m: string, n: number) => of(EVENTS.find(e => e.number === n)!),
    };
    const heatService = {
      getEventHeatInfo: (_m: string, event: number) => of({amount: HEAT_COUNTS[event] ?? 0} as EventHeatInfo),
    };

    TestBed.configureTestingModule({
      providers: [
        {provide: StartService, useValue: startService},
        {provide: EventService, useValue: eventService},
        {provide: HeatService, useValue: heatService},
        {provide: LiveService, useValue: {getLiveStatus: () => of(liveStatus)}},
      ]
    });
    service = TestBed.inject(DisplayDataService);
    timing = TestBed.inject(TimingStateService);
    meetingService = TestBed.inject(CurrentMeetingService);
    spyOn(meetingService, 'setCurrentMeeting').and.callThrough();
    TestBed.inject(DisplayModelService).model.subscribe(m => model = m);
  });

  afterEach(() => service.ngOnDestroy());

  function setHeat(event: number, heat: number, names: Record<number, string> = {}) {
    const h = createEmptyCurrentHeat();
    h.event = event;
    h.heat = heat;
    for (const [lane, name] of Object.entries(names)) {
      const c = createEmptyCompetitor(+lane);
      c.first_name = name;
      h.competitors.set(+lane, c);
    }
    timing.setCurrentHeat(h);
  }

  function selectMeeting() {
    meetingService.setCurrentMeeting(new MeetingImpl({
      meet_id: 'TEST26', series: {name_full: 'Testmeeting'}, iteration: 1, location: {lanes: 6, first_lane: 1}, layout: {}, data: {}
    } as any));
  }

  it('recognises display window URLs', () => {
    expect(isDisplayUrl('/display')).toBeTrue();
    expect(isDisplayUrl('/display/p-1')).toBeTrue();
    expect(isDisplayUrl('/display?demo=preset-final')).toBeTrue();
    expect(isDisplayUrl('/display-setup')).toBeFalse();
    expect(isDisplayUrl('/')).toBeFalse();
  });

  it('publishes a timing-only model without a meeting', () => {
    service.start();
    setHeat(4, 2, {1: 'Anna Müller'});

    expect(model.event!.number).toBe(4);
    expect(model.event!.source).toBe('timing');
    expect(model.lanes.length).toBe(8);
    expect(model.lanes[0].name).toBe('Anna Müller');
    expect(model.meeting).toBeUndefined();
  });

  it('enriches with API data, heat count and the next heat', () => {
    service.start();
    selectMeeting();
    setHeat(1, 1);
    startRequests.get('1/1')!.next([start(2, 'Ben Schmidt')]);
    startRequests.get('1/2')!.next([start(3, 'Clara Weiß')]);

    expect(model.meeting!.id).toBe('TEST26');
    expect(model.laneCount).toBe(6);
    expect(model.event!.source).toBe('api');
    expect(model.heat.count).toBe(2);
    expect(model.lanes[1].name).toBe('Ben Schmidt');
    expect(model.next!.event.number).toBe(1);
    expect(model.next!.heat.number).toBe(2);
    expect(model.next!.lanes[2].name).toBe('Clara Weiß');
  });

  it('skips events without heats for the next heat after the last heat of an event', () => {
    service.start();
    selectMeeting();
    setHeat(1, 2);

    expect(startRequests.has('3/1')).toBeTrue();
    startRequests.get('3/1')!.next([start(1, 'Dora Klein')]);
    startRequests.get('1/2')!.next([]);
    expect(model.next!.event.number).toBe(3);
    expect(model.next!.heat.number).toBe(1);
  });

  it('shows the start list of the current heat, not of a heat whose response came late', () => {
    service.start();
    selectMeeting();
    setHeat(1, 1);
    setHeat(1, 2);
    startRequests.get('1/2')!.next([start(1, 'New Heat')]);
    startRequests.get('1/1')!.next([start(1, 'Old Heat')]);

    expect(model.heat.number).toBe(2);
    expect(model.lanes[0].name).toBe('New Heat');
  });

  it('ignores responses of a previous meeting', () => {
    service.start();
    selectMeeting();
    setHeat(1, 1);
    const oldRequest = startRequests.get('1/1')!;
    meetingService.setCurrentMeeting({} as MeetingImpl);
    oldRequest.next([start(1, 'Old Meeting')]);

    expect(model.meeting).toBeUndefined();
    expect(model.lanes[0].name).toBe('');
  });

  it('does not let timing names of the previous heat override the new start list', () => {
    service.start();
    selectMeeting();
    setHeat(1, 1, {1: 'Anna Müller'});
    const h = timing.currentHeatValue;
    timing.mutateCurrentHeat(x => x.heat = 2);  // same competitors, new heat number
    startRequests.get('1/2')!.next([start(1, 'Ben Schmidt')]);
    expect(model.lanes[0].name).toBe('Ben Schmidt');

    h.competitors.get(1)!.first_name = 'Benjamin Schmidt'; // timing sends the new name
    timing.setCurrentHeat(h);
    expect(model.lanes[0].name).toBe('Benjamin Schmidt');
  });

  it('builds the result from the finish snapshot and clears it on the next start', () => {
    service.start();
    selectMeeting();
    setHeat(1, 1, {1: 'Anna Müller', 2: 'Ben Schmidt'});
    timing.setState(State.RUNNING);
    timing.getOrCreateCompetitor(1).splits.set(100, 650000);
    timing.getOrCreateCompetitor(2).splits.set(100, 640000);
    timing.emitHeatFinished('alge');
    timing.currentHeatValue.competitors.forEach(c => { c.first_name = ''; c.splits.clear(); });
    timing.setState(State.READY);
    timing.setCurrentHeat(timing.currentHeatValue);

    expect(model.phase).toBe('finished');
    expect(model.result!.lanes.slice(0, 2).map(l => [l.rank, l.name])).toEqual([[1, 'Ben Schmidt'], [2, 'Anna Müller']]);

    timing.setState(State.RUNNING);
    timing.emitHeatStarted('alge');
    expect(model.result).toBeUndefined();
  });

  it('shows the start list names in the result when the timing keeps the names of an earlier heat (OMEGA)', () => {
    service.start();
    selectMeeting();
    setHeat(1, 1, {1: 'Old Name'});
    // OMEGA sends no names: the competitors keep theirs, only the heat number changes
    timing.mutateCurrentHeat(h => h.heat = 2);
    startRequests.get('1/2')!.next([start(1, 'Ben Schmidt')]);
    timing.setState(State.RUNNING);
    timing.emitHeatStarted('omega');
    timing.getOrCreateCompetitor(1).splits.set(100, 650000);
    timing.emitHeatFinished('omega');
    timing.currentHeatValue.competitors.forEach(c => c.splits.clear());
    timing.setState(State.READY);
    timing.setCurrentHeat(timing.currentHeatValue);

    expect(model.lanes[0].name).toBe('Ben Schmidt');
    expect(model.result!.heat).toBe(2);
    expect(model.result!.lanes[0].name).toBe('Ben Schmidt');
  });

  it('publishes the start list of the current timing heat', () => {
    let list: {event: number; heat: number; starts: {lane: number; name: string}[]} | undefined;
    service.currentStarts.subscribe(l => list = l);
    service.start();
    selectMeeting();
    setHeat(1, 1);
    expect(list).toEqual(jasmine.objectContaining({event: 1, heat: 1, starts: []}));

    startRequests.get('1/1')!.next([start(2, 'Ben Schmidt')]);
    expect(list!.starts.map(s => [s.lane, s.name])).toEqual([[2, 'Ben Schmidt']]);

    setHeat(1, 2);
    expect(list).toEqual(jasmine.objectContaining({event: 1, heat: 2, starts: []}));
  });

  it('uses the name source of the display config', async () => {
    const config = TestBed.inject(DisplayConfigService);
    service.start();
    setHeat(4, 2, {1: 'Anna Müller'});
    expect(model.lanes[0].name).toBe('Anna Müller');

    await config.save({...config.configValue, nameSource: 'apiOnly'});
    expect(model.lanes[0].name).toBe('');
    window.localStorage.removeItem(DISPLAY_CONFIG_STORAGE_KEY);
  });

  it('records start, finish and heat changes in the timeline', () => {
    service.start();
    setHeat(1, 1, {1: 'Anna Müller'});
    expect(model.timeline.heatSetAt).toBeDefined();
    expect(model.timeline.startedAt).toBeUndefined();

    timing.setState(State.RUNNING);
    timing.emitHeatStarted('manual');
    expect(model.timeline.startedAt).toBeDefined();
    timing.getOrCreateCompetitor(1).splits.set(100, 600000);
    timing.emitHeatFinished('manual');
    expect(model.timeline.finishedAt).toBe(model.result!.finishedAt);
  });

  it('takes breaks from the live status of the meeting', async () => {
    liveStatus = {type: 'BREAK', starts_at: '2026-11-29T12:00:00Z', message: {text: 'Mittagspause', mode: 'REPLACE'}} as LiveStatus;
    service.start();
    selectMeeting();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(model.meetingStatus).toEqual({type: 'BREAK', text: 'Mittagspause', until: '2026-11-29T12:00:00Z'});
    expect(toMeetingStatus(null)).toBeUndefined();
  });

  it('publishes only on changes, with increasing versions', () => {
    const publish = spyOn(TestBed.inject(DisplayModelService), 'publish').and.callThrough();
    service.start();
    setHeat(1, 1);
    const count = publish.calls.count();
    const version = model.version;
    timing.setCurrentHeat(timing.currentHeatValue);
    expect(publish.calls.count()).toBe(count);

    timing.mutateCurrentHeat(h => h.runningTime = 10000);
    expect(publish.calls.count()).toBe(count + 1);
    expect(model.version).toBeGreaterThan(version);
  });
});
