import {TestBed} from '@angular/core/testing';

import {AlgeService} from './alge.service';
import {ImportService} from './import.service';
import {HeatEvent, TimingStateService} from './timing-state.service';
import {State} from '../model/state.model';

// ALGE UDP lines as the parser reads them (tab separated). LaneTime: [3] time (1/10000 s), [7] lap, [9] metres.
const SETUP = [
  'Event\tEventName\t3',
  'Event\tDiscipline\tFreistil',
  'Heat\tHeatNumber\t2',
  'Heat\tDistanceM\t100',
  'Heat\tLaps\t2',
  'Competitor\t1\tFirstName\tAnna',
  'Competitor\t1\tLastName\tMüller',
  'Competitor\t1\tClubName\tSC Aue',
  'Competitor\t2\tFirstName\tBen',
  'Competitor\t2\tLastName\tSchmidt',
  'Competitor\t2\tTeamName\tSV Zwickau',
];
const RACE = [
  'Time\t0\tRunningTime\t0',
  'Time\t1\tLaneTime\t305600\t-\t-\t-\t1\t-\t50.0',
  'Time\t2\tLaneTime\t312300\t-\t-\t-\t1\t-\t50.0',
  'Time\t0\tRunningTime\t450000',
  'Time\t1\tLaneTime\t634500\t-\t-\t-\t2\t-\t100.0',
  'Time\t2\tLaneTime\t651200\t-\t-\t-\t2\t-\t100.0',
  'Time\t0\tRunningTime\t660000',
];
const READY = 'Time\t0\tReady';

describe('AlgeService', () => {
  let service: AlgeService;
  let timingState: TimingStateService;
  let started: HeatEvent[];
  let finished: HeatEvent[];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{
        provide: ImportService,
        useValue: jasmine.createSpyObj('ImportService', ['startHeat', 'laneTime', 'stopHeat'])
      }]
    });
    service = TestBed.inject(AlgeService);
    timingState = TestBed.inject(TimingStateService);
    started = [];
    finished = [];
    timingState.heatStarted.subscribe(e => started.push(e));
    timingState.heatFinished.subscribe(e => finished.push(e));
  });

  const feed = (lines: string[]) => lines.forEach(line => service.processUdpMessage(line + '\r'));

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('emits heatStarted once on the first running time', () => {
    feed(SETUP);
    feed(RACE);

    expect(started.length).toBe(1);
    expect(started[0].source).toBe('alge');
    expect(started[0].heat.event).toBe(3);
    expect(started[0].heat.heat).toBe(2);
    expect(started[0].heat.competitors.get(1)!.first_name).toBe('Anna');
    expect(started[0].heat.competitors.get(1)!.splits.size).toBe(0);
  });

  it('emits the finish snapshot on Ready with names and splits intact', () => {
    feed(SETUP);
    feed(RACE);
    feed([READY]);

    expect(finished.length).toBe(1);
    const heat = finished[0].heat;
    expect(finished[0].source).toBe('alge');
    expect(heat.event).toBe(3);
    expect(heat.heat).toBe(2);
    expect(heat.distance).toBe(100);
    expect(heat.style).toBe('Freistil');
    expect(heat.runningTime).toBe(660000);

    const anna = heat.competitors.get(1)!;
    expect(anna.first_name).toBe('Anna');
    expect(anna.last_name).toBe('Müller');
    expect(anna.team).toBe('SC Aue');
    expect(anna.lap).toBe(2);
    expect(anna.lapM).toBe(100);
    expect(Array.from(anna.splits.entries())).toEqual([[50, 305600], [100, 634500]]);
    expect(heat.competitors.get(2)!.splits.get(100)).toBe(651200);

    // The live heat is cleared by the parser, the snapshot is not affected.
    expect(timingState.stateValue).toBe(State.READY);
    expect(timingState.currentHeatValue.competitors.get(1)!.first_name).toBe('');
    expect(timingState.currentHeatValue.competitors.get(1)!.splits.size).toBe(0);
  });

  it('still emits the finish when the running time was reset to -1 before Ready', () => {
    feed(SETUP);
    feed(RACE);
    feed(['Time\t0\tRunningTime\t-1', READY]);

    expect(finished.length).toBe(1);
    expect(finished[0].heat.competitors.get(2)!.splits.size).toBe(2);
  });

  it('emits no finish for a Ready without a race, nor for a repeated Ready', () => {
    feed(SETUP);
    feed([READY]);
    expect(finished.length).toBe(0);

    feed(RACE);
    feed([READY, READY]);
    expect(finished.length).toBe(1);
  });
});
