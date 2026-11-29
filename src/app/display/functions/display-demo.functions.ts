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

function demoEvent(final: boolean, number = 12): DisplayEvent {
  return {
    number, distance: 100, style: 'Freistil', gender: 'weiblich', isFinal: final, isPrelim: false,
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

export function createDemoModel(options: DemoOptions = {}): DisplayModel {
  const laneCount = Math.min(12, Math.max(1, options.lanes ?? 8));
  const firstLane = options.firstLane ?? 1;
  const phase = options.phase ?? 'running';
  const final = !!options.final;
  const laneNumbers = Array.from({length: laneCount}, (_v, i) => firstLane + i);
  // with 10+ lanes the first lane stays empty, like the outer lanes in many heats
  const skipFirst = laneCount >= 10;
  const starts = demoStarts(laneNumbers, NAMES, skipFirst);
  // one DQ in the result
  if (phase === 'finished' && starts.length > 3) starts[3] = {...starts[3], status: 'dq'};

  const heat: CurrentHeatModel = createEmptyCurrentHeat();
  heat.event = 12;
  heat.heat = 2;
  heat.distance = 100;
  heat.laps = 2;
  heat.style = 'Freistil';
  starts.forEach((start, i) => {
    const c = createEmptyCompetitor(start.lane);
    heat.competitors.set(start.lane, c);
    if (phase === 'ready') return;
    const final100 = FINAL_TIMES[i % FINAL_TIMES.length];
    c.splits.set(50, Math.round(final100 * 0.48));
    c.lap = 1;
    c.lapM = 50;
    // while running, the three fastest lanes are already in
    if (phase === 'finished' || final100 < 605000) {
      c.splits.set(100, final100);
      c.lap = 2;
      c.lapM = 100;
    }
  });
  heat.runningTime = phase === 'running' ? 612300 : phase === 'finished' ? 640200 : -1;

  const event = demoEvent(final);
  const next = {
    event: demoEvent(final),
    heat: {number: 3, count: 4, plannedStart: undefined},
    starts: demoStarts(laneNumbers, NEXT_NAMES, false),
  };
  return buildDisplayModel({
    version: 1,
    timing: {heat, state: phase === 'running' ? State.RUNNING : State.READY},
    meeting: {id: 'DEMO', name: 'Demo-Schwimmfest 2026'},
    firstLane, laneCount,
    current: {event, heatCount: 4, starts},
    finish: phase === 'finished' ? {heat, at: '2026-11-29T10:00:00.000Z', api: {event, heatCount: 4, starts}} : undefined,
    timeline: {
      heatSetAt: '2026-11-29T09:58:00.000Z',
      startedAt: phase === 'ready' ? undefined : '2026-11-29T09:59:00.000Z',
      finishedAt: phase === 'finished' ? '2026-11-29T10:00:00.000Z' : undefined,
    },
    next,
  });
}
