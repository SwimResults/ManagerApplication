import {Injectable} from '@angular/core';
import {BehaviorSubject, Subject} from 'rxjs';
import {Competitor, CurrentHeatModel} from '../model/current-heat.model';
import {State} from '../model/state.model';

export function createEmptyCurrentHeat(): CurrentHeatModel {
  return {
    event: 0,
    heat: 0,
    distance: 0,
    laps: 0,
    style: '',
    runningTime: -1,
    competitors: new Map<number, Competitor>()
  } as CurrentHeatModel;
}

export function createEmptyCompetitor(lane: number): Competitor {
  return {
    lane,
    first_name: '',
    last_name: '',
    team: '',
    lap: 0,
    lapM: 0,
    splits: new Map<number, number>()
  } as Competitor;
}

/** Which timing source signalled a heat start or finish. */
export type TimingSource = 'alge' | 'omega' | 'manual';

/** A start or finish signal with a deep copy of the heat at that moment. */
export interface HeatEvent {
  /** Independent copy: later changes to the live heat (e.g. ALGE clearing names at the finish) don't affect it. */
  heat: CurrentHeatModel;
  /** ISO timestamp of the signal. */
  at: string;
  source: TimingSource;
}

export function cloneCurrentHeat(heat: CurrentHeatModel): CurrentHeatModel {
  const competitors = new Map<number, Competitor>();
  heat.competitors.forEach((competitor, lane) => {
    competitors.set(lane, {...competitor, splits: new Map(competitor.splits)});
  });
  return {...heat, competitors};
}

function hasSplits(heat: CurrentHeatModel): boolean {
  for (const competitor of heat.competitors.values()) {
    if (competitor.splits.size > 0) return true;
  }
  return false;
}

@Injectable({
  providedIn: 'root'
})
export class TimingStateService {
  private currentHeatSubject = new BehaviorSubject<CurrentHeatModel>(createEmptyCurrentHeat());
  currentHeat = this.currentHeatSubject.asObservable();

  private stateSubject = new BehaviorSubject<State>(State.NOT_RUNNING);
  state = this.stateSubject.asObservable();

  private heatStartedSubject = new Subject<HeatEvent>();
  /** Start signal of a heat (split times already reset, names still set). */
  heatStarted = this.heatStartedSubject.asObservable();

  private heatFinishedSubject = new Subject<HeatEvent>();
  /** Finish signal of a heat, with the heat as it was before the source cleared anything. */
  heatFinished = this.heatFinishedSubject.asObservable();

  get currentHeatValue(): CurrentHeatModel {
    return this.currentHeatSubject.value;
  }

  get stateValue(): State {
    return this.stateSubject.value;
  }

  setCurrentHeat(runningHeat: CurrentHeatModel) {
    this.currentHeatSubject.next(runningHeat);
  }

  setState(state: State) {
    this.stateSubject.next(state);
  }

  mutateCurrentHeat(mutator: (heat: CurrentHeatModel) => void) {
    mutator(this.currentHeatSubject.value);
    this.currentHeatSubject.next(this.currentHeatSubject.value);
  }

  resetCurrentHeat() {
    this.currentHeatSubject.next(createEmptyCurrentHeat());
  }

  getOrCreateCompetitor(lane: number): Competitor {
    if (!this.currentHeatSubject.value.competitors.has(lane)) {
      this.currentHeatSubject.value.competitors.set(lane, createEmptyCompetitor(lane));
    }

    return this.currentHeatSubject.value.competitors.get(lane)!;
  }

  /** Call on the start signal, after resetting the split times. */
  emitHeatStarted(source: TimingSource) {
    this.heatStartedSubject.next({heat: cloneCurrentHeat(this.currentHeatValue), at: new Date().toISOString(), source});
  }

  /**
   * Call on the finish signal, **before** clearing names or splits and before switching the state to READY.
   * Emits only if a heat was actually run (state RUNNING or split times present), so a "ready" signal
   * without a preceding race doesn't produce an empty result.
   */
  emitHeatFinished(source: TimingSource) {
    const heat = this.currentHeatValue;
    if (this.stateValue !== State.RUNNING && !hasSplits(heat)) return;
    this.heatFinishedSubject.next({heat: cloneCurrentHeat(heat), at: new Date().toISOString(), source});
  }
}
