// Demo data for the display: a heat with names, splits, a finish and a next heat, built with the real
// buildDisplayModel(). Used by `#/display?demo=…` (development, screenshots) and the settings preview.

import {CurrentHeatModel} from '../../core/model/current-heat.model';
import {State} from '../../core/model/state.model';
import {createEmptyCompetitor, createEmptyCurrentHeat} from '../../core/service/timing-state.service';
import {DisplayEvent, DisplayModel} from '../model/display-model';
import {buildDisplayModel, DisplayStart} from './display-model.functions';

export type DemoPhase = 'ready' | 'running' | 'finished';

export interface DemoOptions {
  lanes?: number;
  firstLane?: number;
  phase?: DemoPhase;
  final?: boolean;
  /** Every lane swims its own style (points races). */
  styles?: boolean;
}

const NAMES = ['Anna Müller', 'Ben Schmidt', 'Clara Weiß', 'David Krüger', 'Emma Hoffmann', 'Felix Wagner',
  'Greta Schäfer', 'Hannes Lehmann', 'Ida Zimmermann', 'Jonas Hartmann', 'Klara Neumann', 'Lukas Schwarz'];
const NEXT_NAMES = ['Mia Fischer', 'Noah Becker', 'Lea Richter', 'Paul Wolf', 'Sophie Braun', 'Tim Koch',
  'Lina Vogel', 'Max Jäger', 'Ella Roth', 'Finn Sommer', 'Nora Busch', 'Erik Haas'];
const TEAMS = ['SC Aue', 'Schwimmverein Zwickau e.V.', 'SV Chemnitz', 'Dresdner SC 1898', 'SSV Leipzig',
  'SG Erzgebirge', 'Aquatics Prague No1', 'Schwimmclub Magdeburg'];
/** Final times (1/10000 s) by lane index, deliberately not in lane order. */
const FINAL_TIMES = [612300, 598400, 604100, 621700, 598400, 633900, 609800, 640200, 615500, 627300, 601900, 618800];

const ALGE = (seconds: number) => Math.round(seconds * 10000);
const OWN_STYLES: [string, string][] = [['BACKSTROKE', 'Rücken'], ['BREASTSTROKE', 'Brust'], ['BUTTERFLY', 'Schmetterling'],
  ['MEDLEY', 'Lagen'], ['FREESTYLE', 'Freistil']];

function demoEvent(final: boolean, number = 12): DisplayEvent {
  return {
    number, distance: 100, style: 'Freistil', styleKey: 'FREESTYLE', gender: 'weiblich', genderKey: 'FEMALE', isFinal: final, isPrelim: false,
    finalName: final ? 'Finale' : undefined,
    fullName: `100m Freistil weiblich${final ? ' Finale' : ''}`, source: 'api',
  };
}

function demoStarts(lanes: number[], names: string[], skipFirst: boolean): DisplayStart[] {
  return lanes
    .filter((_lane, i) => !(skipFirst && i === 0))
    .map((lane, i) => ({
      lane,
      name: names[i % names.length],
      year: 2010 + (i % 5),
      team: TEAMS[i % TEAMS.length],
      registrationTime: FINAL_TIMES[i % FINAL_TIMES.length] + ALGE(1.5 - (i % 4) * 0.8),
    }));
}

interface DemoBuild {
  lanes: number;
  firstLane: number;
  final: boolean;
  /** Race time (1/10000 s) or null before the start. */
  raceTime: number | null;
  finished: boolean;
  dq: boolean;
  styles?: boolean;
  timeline: DisplayModel['timeline'];
  finishedAt?: string;
}

function buildDemo(o: DemoBuild): DisplayModel {
  const laneNumbers = Array.from({length: o.lanes}, (_v, i) => o.firstLane + i);
  // with 10+ lanes the first lane stays empty, like the outer lanes in many heats
  const starts = demoStarts(laneNumbers, NAMES, o.lanes >= 10);
  if (o.dq && starts.length > 3) starts[3] = {...starts[3], status: 'dq'};
  if (o.styles) {
    starts.forEach((s, i) => {
      const [styleKey, style] = OWN_STYLES[i % OWN_STYLES.length];
      starts[i] = {...s, styleKey, style};
    });
  }

  const heat: CurrentHeatModel = createEmptyCurrentHeat();
  heat.event = 12;
  heat.heat = 2;
  heat.distance = 100;
  heat.laps = 2;
  heat.style = 'Freistil';
  starts.forEach((start, i) => {
    const c = createEmptyCompetitor(start.lane);
    heat.competitors.set(start.lane, c);
    if (o.raceTime === null) return;
    const final100 = FINAL_TIMES[i % FINAL_TIMES.length];
    const split50 = Math.round(final100 * 0.48);
    if (o.finished || o.raceTime >= split50) {
      c.splits.set(50, split50);
      c.lap = 1;
      c.lapM = 50;
    }
    if (o.finished || o.raceTime >= final100) {
      c.splits.set(100, final100);
      c.lap = 2;
      c.lapM = 100;
    }
  });
  heat.runningTime = o.raceTime ?? -1;

  const event = demoEvent(o.final);
  const next = {
    event: demoEvent(o.final),
    heat: {number: 3, count: 4, plannedStart: undefined},
    starts: demoStarts(laneNumbers, NEXT_NAMES, false),
  };
  const finishedAt = o.finishedAt ?? '2026-11-29T10:00:00.000Z';
  return buildDisplayModel({
    version: 1,
    timing: {heat, state: o.raceTime !== null && !o.finished ? State.RUNNING : State.READY},
    meeting: {id: 'DEMO', name: 'Demo-Schwimmfest 2026', course: 'LCM'},
    firstLane: o.firstLane, laneCount: o.lanes,
    current: {event, heatCount: 4, starts},
    finish: o.finished ? {heat, at: finishedAt, api: {event, heatCount: 4, starts}} : undefined,
    next,
    timeline: o.timeline,
  });
}

/** Final times (1/10000 s) of the running demo at which the three fastest lanes are in. */
const DEMO_RUNNING_TIME = 605000;

export function createDemoModel(options: DemoOptions = {}): DisplayModel {
  const phase = options.phase ?? 'running';
  return buildDemo({
    lanes: Math.min(12, Math.max(1, options.lanes ?? 8)),
    firstLane: options.firstLane ?? 1,
    final: !!options.final,
    styles: !!options.styles,
    raceTime: phase === 'ready' ? null : phase === 'running' ? DEMO_RUNNING_TIME : 640200,
    finished: phase === 'finished',
    dq: phase === 'finished',
    timeline: {
      heatSetAt: '2026-11-29T09:58:00.000Z',
      startedAt: phase === 'ready' ? undefined : '2026-11-29T09:59:00.000Z',
      finishedAt: phase === 'finished' ? '2026-11-29T10:00:00.000Z' : undefined,
    },
  });
}

export interface RaceSimulation {
  model: DisplayModel;
  /** Virtual clock for the scene engine. */
  now: Date;
  /** The simulation has run through (results and next heat shown). */
  done: boolean;
}

/** Real seconds before the simulated start. */
const SIM_START_DELAY_MS = 2000;
/** Race time runs this many times faster than real time. */
export const SIM_SPEED = 4;

/**
 * A heat played back in time lapse for the settings preview: ready → start → splits → finish (with a DQ) → results
 * and next heat by the profile's automation. `elapsedMs` is real time since the simulation started; `afterFinishMs`
 * is how long to keep running after the finish (results + next heat).
 */
export function simulateRace(elapsedMs: number, options: Omit<DemoOptions, 'phase'> = {}, afterFinishMs = 25_000,
                             start = new Date('2026-11-29T10:00:00.000Z')): RaceSimulation {
  const lanes = Math.min(12, Math.max(1, options.lanes ?? 8));
  const startedMs = start.getTime() + SIM_START_DELAY_MS;
  const now = new Date(start.getTime() + elapsedMs);
  const slowest = Math.max(...FINAL_TIMES.slice(0, lanes));
  const raceDuration = slowest / 10 / SIM_SPEED;  // ms of real time
  const raceElapsed = elapsedMs - SIM_START_DELAY_MS;
  const finished = raceElapsed >= raceDuration;
  const finishedAt = new Date(startedMs + raceDuration).toISOString();

  const model = buildDemo({
    lanes,
    firstLane: options.firstLane ?? 1,
    final: !!options.final,
    styles: !!options.styles,
    raceTime: raceElapsed < 0 ? null : finished ? slowest : Math.round(raceElapsed * 10 * SIM_SPEED),
    finished,
    dq: finished,
    finishedAt,
    timeline: {
      heatSetAt: start.toISOString(),
      startedAt: raceElapsed < 0 ? undefined : new Date(startedMs).toISOString(),
      finishedAt: finished ? finishedAt : undefined,
    },
  });
  return {model, now, done: finished && raceElapsed - raceDuration >= afterFinishMs};
}
