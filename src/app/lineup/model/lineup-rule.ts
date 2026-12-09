// Start list rules (docs/lineup-rules.md): a declarative description of how the heats of a target event are filled.
// A rule only proposes a line-up; the operator reviews it and applies it through StartService.setHeatLineup.

import type {SyncState} from '../../core/settings-sync/settings-sync.functions';

export const LINEUP_RULES_FORMAT = 'swimresults-lineup-rules';
export const LINEUP_RULES_VERSION = 1;

/**
 * bestPoints / sumPoints: best / sum of the athlete's points in the `from` events.
 * points: points in the `from` heat. time: final time in the `from` heat (lower is better).
 */
export const SCORE_KEYS = ['bestPoints', 'sumPoints', 'points', 'time'] as const;
export type ScoreKey = typeof SCORE_KEYS[number];

/** seeded: best in the middle lanes. keep: same lane as in the `from` heat. fixed: `laneOrder` by rank. */
export const LANE_MODES = ['seeded', 'keep', 'fixed'] as const;
export type LaneMode = typeof LANE_MODES[number];

/** event: no own style. fromBestEvent: style of the best-scoring `from` event. keep: as in the `from` heat. */
export const STYLE_MODES = ['event', 'fromBestEvent', 'keep'] as const;
export type StyleMode = typeof STYLE_MODES[number];

/**
 * Where the athletes of a round come from: earlier events of the meeting, or one heat of any event
 * (`heat` of `event`; without `event` the target event's heat).
 */
export interface RoundSource {
  events?: number[];
  heat?: number;
  /** Event of the source `heat`; undefined = the target event. */
  event?: number;
}

export interface LineupRound {
  /** Heat of the target event this round fills. */
  heat: number;
  from: RoundSource;
  score: ScoreKey;
  /** Keep the best `take`. */
  take?: number;
  /** Remove the worst `drop`. */
  drop?: number;
  lanes: LaneMode;
  /** Lanes by rank for `lanes: 'fixed'` (first = best). */
  laneOrder?: number[];
  style: StyleMode;
}

export interface LineupRule {
  id: string;
  /** meet_id of the meeting. */
  meeting: string;
  name: string;
  target: {event: number};
  rounds: LineupRound[];
}

/** Stored in lineup-rules.json (Electron) or localStorage (browser), and the export format. */
export interface LineupRulesFile {
  format: typeof LINEUP_RULES_FORMAT;
  version: number;
  rules: LineupRule[];
  /** Server sync state per meet_id (only in the local file, not in exports and not on the server). */
  sync?: Record<string, SyncState>;
}

/** The customer format this was built for: top 8 by best points, then two heats that drop 2 each, lanes kept. */
export function exampleRule(meeting: string, targetEvent: number, qualifyingEvents: number[]): Omit<LineupRule, 'id' | 'name'> {
  return {
    meeting,
    target: {event: targetEvent},
    rounds: [
      {heat: 1, from: {events: qualifyingEvents}, score: 'bestPoints', take: 8, lanes: 'seeded', style: 'fromBestEvent'},
      {heat: 2, from: {heat: 1}, score: 'points', drop: 2, lanes: 'keep', style: 'keep'},
      {heat: 3, from: {heat: 2}, score: 'points', drop: 2, lanes: 'keep', style: 'keep'},
    ],
  };
}
