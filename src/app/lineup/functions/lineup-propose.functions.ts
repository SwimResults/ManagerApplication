// Proposes the line-up of one heat from a start list rule: select, score, rank, cut (with ties), lanes, style.
// Pure: the data (events, starts, meeting) is loaded by LineupDataService. Times are ALGE units (1/10000 s).

import {HeatLineupEntry, lineupEntryOf, Start, StartImpl} from '@swimresults/angular';
import {baseTimeTableFor, PointsEvent, pointsFor, withStyle} from '../../core/points/points.functions';
import {PointsCourse} from '../../core/points/points-base-times';
import {nanosecondsToAlge} from '../../display/functions/display-format.functions';
import {LineupRound, LineupRule} from '../model/lineup-rule';
import {roundForHeat, sourceEventOf} from './lineup-rule.functions';

export interface RuleEvent extends PointsEvent {
  number: number;
}

export interface RuleData {
  /** Target and source events (also of source heats) by number. */
  events: Record<number, RuleEvent>;
  /** All starts (every heat) by event number. */
  starts: Record<number, Start[]>;
  /** Meeting's course and start date; without a course only points from the API count. */
  course?: PointsCourse;
  date?: string;
  firstLane: number;
  laneCount: number;
}

/** An athlete that could swim the heat. */
export interface Candidate {
  /** Athlete identity: id, else normalised name and year. */
  key: string;
  /** The start the athlete comes from (athlete fields for the new start). */
  start: Start;
  name: string;
  /** Points, or the final time for score 'time'; undefined = no valid result. */
  score?: number;
  /** Event that gave the score (from events). */
  sourceEvent?: number;
  /** Style the athlete swims in the heat (by the round's style mode); undefined = the event's. */
  styleKey?: string;
  /** Lane in the source heat (from heat). */
  fromLane?: number;
  /** Shared on equal scores; undefined without a score. */
  rank?: number;
}

export interface ProposalEntry extends Candidate {
  lane: number;
}

/** Equal scores across the cut: the operator picks `places` of `candidates` to advance. */
export interface LineupTie {
  score?: number;
  candidates: Candidate[];
  places: number;
}

export interface LineupProposal {
  round: LineupRound;
  /** All candidates, best first. */
  ranked: Candidate[];
  /** How many advance. */
  advance: number;
  /** Unresolved tie at the cut; `entries` stays empty until it is resolved. */
  tie?: LineupTie;
  /** Advancing athletes with lanes, in lane order. */
  entries: ProposalEntry[];
  dropped: Candidate[];
  /** i18n codes below LINEUP.PROPOSAL (no round, no candidates, unscored athletes advance, lanes missing). */
  problems: string[];
}

const ZERO_ID = /^0{24}$/;

function normalizedName(name: string | undefined): string {
  return (name ?? '').trim().split(/\s+/).join(' ').toLowerCase();
}

export function athleteKey(start: Start): string {
  if (start.athlete && !ZERO_ID.test(start.athlete)) return `id:${start.athlete}`;
  return `name:${normalizedName(start.athlete_name)}/${start.athlete_year ?? 0}`;
}

function isDisqualified(start: StartImpl): boolean {
  return !!(start.disqualification?.type?.trim() || start.disqualification?.reason?.trim());
}

/** Final time (ALGE units) of a start without a disqualification, else undefined. */
export function finalTimeOf(start: Start): number | undefined {
  const s = start instanceof StartImpl ? start : new StartImpl(start);
  if (isDisqualified(s)) return undefined;
  return nanosecondsToAlge(s.getResultMilliseconds());
}

/** Points of a start: from the API if set, else computed with the start's own style (or the event's). */
export function pointsOfStart(start: Start, event: RuleEvent | undefined, data: Pick<RuleData, 'course' | 'date'>): number | undefined {
  const s = start instanceof StartImpl ? start : new StartImpl(start);
  if (isDisqualified(s)) return undefined;
  if (s.points > 0) return s.points;
  if (!event || !data.course) return undefined;
  const context = withStyle({event, table: baseTimeTableFor(data.course, data.date)}, s.style || undefined);
  return pointsFor(finalTimeOf(s), context);
}

function activeStarts(starts: Start[] | undefined): Start[] {
  return (starts ?? []).filter(s => !s.emptyLane && (s.athlete_name?.trim() || (s.athlete && !ZERO_ID.test(s.athlete))));
}

function candidatesFromEvents(round: LineupRound, data: RuleData): Candidate[] {
  const byKey = new Map<string, Candidate & {best?: number}>();
  for (const number of round.from.events ?? []) {
    const event = data.events[number];
    for (const start of activeStarts(data.starts[number])) {
      const key = athleteKey(start);
      let candidate = byKey.get(key);
      if (!candidate) {
        candidate = {key, start, name: start.athlete_name?.trim() ?? ''};
        byKey.set(key, candidate);
      }
      const points = pointsOfStart(start, event, data);
      if (points === undefined) continue;
      if (round.score === 'sumPoints') candidate.score = (candidate.score ?? 0) + points;
      // the best single event decides the style (and the score for bestPoints)
      if (candidate.best === undefined || points > candidate.best) {
        candidate.best = points;
        candidate.sourceEvent = number;
        candidate.styleKey = start.style || event?.styleKey;
        candidate.start = start;
        if (round.score === 'bestPoints') candidate.score = points;
      }
    }
  }
  return [...byKey.values()].map(({best: _best, ...candidate}) => candidate);
}

function candidatesFromHeat(rule: LineupRule, round: LineupRound, data: RuleData): Candidate[] {
  const number = sourceEventOf(rule, round);
  const event = data.events[number];
  const otherEvent = number !== rule.target.event;
  // a heat of another event brings its style along when it differs from the target event's
  const targetStyle = data.events[rule.target.event]?.styleKey;
  const styleOf = (start: Start) => start.style || (otherEvent && event?.styleKey !== targetStyle ? event?.styleKey : undefined);
  return activeStarts(data.starts[number]).filter(s => s.heat_number === round.from.heat).map(start => ({
    key: athleteKey(start),
    start,
    name: start.athlete_name?.trim() ?? '',
    score: round.score === 'time' ? finalTimeOf(start) : pointsOfStart(start, event, data),
    styleKey: styleOf(start),
    fromLane: start.lane,
  }));
}

/** Best first: higher points (lower time), no score last, then by name. Equal scores share the rank. */
export function rankCandidates(candidates: Candidate[], lowerIsBetter: boolean): Candidate[] {
  const sorted = [...candidates].sort((a, b) => {
    if (a.score !== undefined && b.score !== undefined && a.score !== b.score) {
      return lowerIsBetter ? a.score - b.score : b.score - a.score;
    }
    if ((a.score === undefined) !== (b.score === undefined)) return a.score === undefined ? 1 : -1;
    return a.name.localeCompare(b.name);
  });
  const ranked: Candidate[] = [];
  sorted.forEach((c, i) => {
    const previous = ranked[i - 1];
    const rank = c.score === undefined ? undefined : previous?.score === c.score ? previous.rank : i + 1;
    ranked.push({...c, rank});
  });
  return ranked;
}

/** Pool lanes in seeding order: the middle lane first, then alternating outwards (8 lanes: 4 5 3 6 2 7 1 8). */
export function seedingOrder(firstLane: number, laneCount: number): number[] {
  const middle = Math.floor((laneCount - 1) / 2);
  return Array.from({length: Math.max(0, laneCount)}, (_v, k) => {
    const offset = Math.ceil(k / 2) * (k % 2 === 1 ? 1 : -1); // 0, +1, -1, +2, -2, …
    return firstLane + middle + offset;
  });
}

function assignLanes(round: LineupRound, advancing: Candidate[], data: RuleData, problems: string[]): ProposalEntry[] {
  let lanes: (number | undefined)[];
  if (round.lanes === 'keep') {
    lanes = advancing.map(c => c.fromLane);
  } else if (round.lanes === 'fixed') {
    lanes = advancing.map((_c, i) => round.laneOrder?.[i]);
  } else {
    const order = seedingOrder(data.firstLane, data.laneCount);
    lanes = advancing.map((_c, i) => order[i]);
  }
  if (lanes.some(l => l === undefined)) problems.push('LANES_MISSING');
  return advancing
    .map((c, i) => ({...c, lane: lanes[i]!}))
    .filter(e => e.lane !== undefined)
    .sort((a, b) => a.lane - b.lane);
}

/**
 * Proposal for `heat` of the rule's target event. `tieChoice` = keys of the tied athletes the operator lets advance;
 * it resolves the tie only if it names exactly `tie.places` of them.
 */
export function proposeLineup(rule: LineupRule, heat: number, data: RuleData, tieChoice: string[] = []): LineupProposal {
  const round = roundForHeat(rule, heat);
  if (!round) {
    return {round: {heat, from: {}, score: 'points', lanes: 'seeded', style: 'event'}, ranked: [], advance: 0,
      entries: [], dropped: [], problems: ['NO_ROUND']};
  }
  const problems: string[] = [];
  const candidates = round.from.events?.length ? candidatesFromEvents(round, data) : candidatesFromHeat(rule, round, data);
  if (!candidates.length) problems.push('NO_CANDIDATES');

  const style = (c: Candidate) => round.style === 'event' ? undefined : c.styleKey;
  const ranked = rankCandidates(candidates, round.score === 'time').map(c => ({...c, styleKey: style(c)}));
  const n = ranked.length;
  const advance = round.take !== undefined ? Math.min(round.take, n) : round.drop !== undefined ? Math.max(0, n - round.drop) : n;

  let advancing = ranked.slice(0, advance);
  let dropped = ranked.slice(advance);
  let tie: LineupTie | undefined;
  if (advance > 0 && advance < n && ranked[advance - 1].score === ranked[advance].score) {
    const score = ranked[advance - 1].score;
    const first = ranked.findIndex(c => c.score === score);
    const group = ranked.filter(c => c.score === score);
    const places = advance - first;
    const chosen = group.filter(c => tieChoice.includes(c.key));
    if (chosen.length === places) {
      advancing = [...ranked.slice(0, first), ...chosen];
      dropped = ranked.filter(c => !advancing.includes(c));
    } else {
      tie = {score, candidates: group, places};
    }
  }

  if (advancing.some(c => c.score === undefined)) problems.push('UNSCORED_ADVANCE');
  if (round.take !== undefined && n < round.take) problems.push('FEWER_THAN_TAKE');
  if (!tie && round.lanes === 'seeded' && advancing.length > data.laneCount) problems.push('TOO_MANY_FOR_LANES');

  const entries = tie ? [] : assignLanes(round, advancing, data, problems);
  return {round, ranked, advance, tie, entries, dropped, problems};
}

/** Line-up for StartService.setHeatLineup. */
export function toLineupEntries(proposal: LineupProposal): HeatLineupEntry[] {
  return proposal.entries.map(e => lineupEntryOf(e.start, {lane: e.lane, style: e.styleKey ?? ''}));
}

// --- preview ---------------------------------------------------------------------------------------

export interface LineupDiffRow {
  kind: 'new' | 'kept' | 'removed';
  name: string;
  lane?: number;
  previousLane?: number;
  style?: string;
  previousStyle?: string;
  moved: boolean;
  restyled: boolean;
  /** A removed start with results: the server refuses the line-up (409). */
  hasResults: boolean;
}

function sameAthlete(start: Start, entry: HeatLineupEntry, byId: boolean): boolean {
  if (byId) return !!entry.athlete && start.athlete === entry.athlete;
  if (!entry.athlete_name || normalizedName(start.athlete_name) !== normalizedName(entry.athlete_name)) return false;
  return !entry.athlete_year || !start.athlete_year || entry.athlete_year === start.athlete_year;
}

/** What applying `entries` changes in the heat (matched like the server: athlete id, then name and year). */
export function diffLineup(current: Start[], entries: HeatLineupEntry[]): LineupDiffRow[] {
  const starts = current.filter(s => !s.emptyLane);
  const used = new Set<Start>();
  const match = new Map<HeatLineupEntry, Start>();
  for (const byId of [true, false]) {
    for (const entry of entries) {
      if (match.has(entry)) continue;
      const start = starts.find(s => !used.has(s) && sameAthlete(s, entry, byId));
      if (start) {
        match.set(entry, start);
        used.add(start);
      }
    }
  }
  const rows: LineupDiffRow[] = entries.map(entry => {
    const start = match.get(entry);
    if (!start) {
      return {kind: 'new', name: entry.athlete_name ?? '', lane: entry.lane, style: entry.style, moved: false,
        restyled: false, hasResults: false};
    }
    return {kind: 'kept', name: entry.athlete_name ?? start.athlete_name ?? '', lane: entry.lane, previousLane: start.lane,
      style: entry.style, previousStyle: start.style || undefined, moved: start.lane !== entry.lane,
      restyled: (start.style || undefined) !== (entry.style || undefined), hasResults: false};
  });
  starts.filter(s => !used.has(s)).forEach(s => rows.push({
    kind: 'removed', name: s.athlete_name ?? '', previousLane: s.lane, previousStyle: s.style || undefined,
    moved: false, restyled: false, hasResults: new StartImpl(s).hasResult(),
  }));
  return rows.sort((a, b) => (a.lane ?? a.previousLane ?? 0) - (b.lane ?? b.previousLane ?? 0));
}
