import {TestBed} from '@angular/core/testing';

import {ManualTimingService} from './manual-timing.service';
import {ImportService} from './import.service';
import {HeatEvent, TimingStateService} from './timing-state.service';

describe('ManualTimingService', () => {
  let service: ManualTimingService;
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
    service = TestBed.inject(ManualTimingService);
    timingState = TestBed.inject(TimingStateService);
    started = [];
    finished = [];
    timingState.heatStarted.subscribe(e => started.push(e));
    timingState.heatFinished.subscribe(e => finished.push(e));

    service.applySetup({
      event: 5, heat: 1, distance: 50, lapLength: 25, style: 'Brust',
      lanes: [{lane: 1, name: 'Anna Müller', team: 'SC Aue', year: 2012}]
    });
  });

  afterEach(() => service.reset());

  it('emits start and finish with the heat', () => {
    expect(service.start()).toBeTrue();
    service.laneTime(1, 250000, 25, false);
    service.laneTime(1, 520000, 50, true);
    service.finish();

    expect(started.length).toBe(1);
    expect(started[0].source).toBe('manual');
    expect(started[0].heat.event).toBe(5);

    expect(finished.length).toBe(1);
    const lane = finished[0].heat.competitors.get(1)!;
    expect(lane.first_name).toBe('Anna Müller');
    expect(Array.from(lane.splits.entries())).toEqual([[25, 250000], [50, 520000]]);
    expect(finished[0].heat.runningTime).toBeGreaterThanOrEqual(0);
  });

  it('emits no finish without a start', () => {
    service.finish();
    expect(finished.length).toBe(0);
  });
});
