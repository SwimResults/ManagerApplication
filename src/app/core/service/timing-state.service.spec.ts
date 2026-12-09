import {TestBed} from '@angular/core/testing';
import {cloneCurrentHeat, createEmptyCompetitor, HeatEvent, TimingStateService} from './timing-state.service';
import {State} from '../model/state.model';

describe('TimingStateService', () => {
  let service: TimingStateService;
  let finished: HeatEvent[];
  let started: HeatEvent[];

  beforeEach(() => {
    service = TestBed.inject(TimingStateService);
    finished = [];
    started = [];
    service.heatFinished.subscribe(e => finished.push(e));
    service.heatStarted.subscribe(e => started.push(e));
  });

  it('cloneCurrentHeat copies competitors and splits deeply', () => {
    const competitor = service.getOrCreateCompetitor(3);
    competitor.first_name = 'Anna';
    competitor.splits.set(50, 305600);

    const copy = cloneCurrentHeat(service.currentHeatValue);
    competitor.first_name = '';
    competitor.splits.clear();
    service.currentHeatValue.competitors.set(4, createEmptyCompetitor(4));

    expect(copy.competitors.size).toBe(1);
    expect(copy.competitors.get(3)!.first_name).toBe('Anna');
    expect(copy.competitors.get(3)!.splits.get(50)).toBe(305600);
  });

  it('emits the finish snapshot while running', () => {
    service.setState(State.RUNNING);
    service.emitHeatFinished('manual');

    expect(finished.length).toBe(1);
    expect(finished[0].source).toBe('manual');
    expect(Date.parse(finished[0].at)).not.toBeNaN();
    expect(finished[0].heat).not.toBe(service.currentHeatValue);
  });

  it('emits the finish snapshot when splits exist although the state is no longer RUNNING', () => {
    service.setState(State.NOT_RUNNING);
    service.getOrCreateCompetitor(1).splits.set(100, 600000);
    service.emitHeatFinished('alge');

    expect(finished.length).toBe(1);
  });

  it('does not emit a finish without a race', () => {
    service.setState(State.NOT_RUNNING);
    service.getOrCreateCompetitor(1).first_name = 'Anna';
    service.emitHeatFinished('omega');

    expect(finished.length).toBe(0);
  });

  it('emits the start signal with a copy of the heat', () => {
    service.getOrCreateCompetitor(2).first_name = 'Ben';
    service.emitHeatStarted('omega');
    service.getOrCreateCompetitor(2).first_name = '';

    expect(started.length).toBe(1);
    expect(started[0].heat.competitors.get(2)!.first_name).toBe('Ben');
  });
});
