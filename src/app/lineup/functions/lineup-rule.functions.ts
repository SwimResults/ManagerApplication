// Validation and storage format of start list rules. Pure, so the UI, the service and tests share it.

import {
  LANE_MODES, LINEUP_RULES_FORMAT, LINEUP_RULES_VERSION, LineupRound, LineupRule, LineupRulesFile, SCORE_KEYS, STYLE_MODES
} from '../model/lineup-rule';
import {cleanSyncStates} from '../../core/settings-sync/settings-sync.functions';

/** A problem of a rule; `round` is the index in `rule.rounds`. `code` is the i18n key below LINEUP.PROBLEM. */
export interface RuleProblem {
  code: string;
  round?: number;
}

const isPositiveInt = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;
const isCount = (v: unknown) => v === undefined || (Number.isInteger(v) && (v as number) >= 0);

function roundProblems(rule: LineupRule, round: LineupRound, index: number, heats: Set<number>): RuleProblem[] {
  const p = (code: string): RuleProblem => ({code, round: index});
  const problems: RuleProblem[] = [];
  // an empty event list still means "source = events" (to be filled in), so only SOURCE_ONE is reported
  const fromEvents = round.from?.events !== undefined;
  const fromHeat = round.from?.heat !== undefined;

  if (!isPositiveInt(round.heat)) problems.push(p('HEAT_INVALID'));
  else if (heats.has(round.heat)) problems.push(p('HEAT_TWICE'));
  else heats.add(round.heat);

  if (fromEvents === fromHeat || (fromEvents && !round.from.events!.length)) problems.push(p('SOURCE_ONE'));
  if (fromEvents && round.from.events!.some(e => !isPositiveInt(e))) problems.push(p('SOURCE_EVENT_INVALID'));
  if (fromEvents && round.from.events!.includes(rule.target?.event)) problems.push(p('SOURCE_IS_TARGET'));
  if (round.from?.event !== undefined && (!fromHeat || !isPositiveInt(round.from.event))) problems.push(p('SOURCE_HEAT_EVENT_INVALID'));
  // a heat of the target event must be an earlier one; a heat of another event can be any
  if (fromHeat && (!isPositiveInt(round.from.heat) || (sourceEventOf(rule, round) === rule.target?.event && round.from.heat! >= round.heat))) {
    problems.push(p('SOURCE_HEAT_INVALID'));
  }

  if (!SCORE_KEYS.includes(round.score)) problems.push(p('SCORE_INVALID'));
  else if (fromEvents && (round.score === 'points' || round.score === 'time')) problems.push(p('SCORE_NEEDS_HEAT'));
  else if (fromHeat && (round.score === 'bestPoints' || round.score === 'sumPoints')) problems.push(p('SCORE_NEEDS_EVENTS'));

  if (!isCount(round.take) || !isCount(round.drop)) problems.push(p('COUNT_INVALID'));
  if (round.take !== undefined && round.drop !== undefined) problems.push(p('TAKE_AND_DROP'));

  if (!LANE_MODES.includes(round.lanes)) problems.push(p('LANES_INVALID'));
  else if (round.lanes === 'keep' && !fromHeat) problems.push(p('LANES_KEEP_NEEDS_HEAT'));
  else if (round.lanes === 'fixed') {
    const order = round.laneOrder ?? [];
    if (!order.length || order.some(l => !Number.isInteger(l) || l < 0) || new Set(order).size !== order.length) {
      problems.push(p('LANE_ORDER_INVALID'));
    }
  }

  if (!STYLE_MODES.includes(round.style)) problems.push(p('STYLE_INVALID'));
  else if (round.style === 'keep' && !fromHeat) problems.push(p('STYLE_KEEP_NEEDS_HEAT'));
  else if (round.style === 'fromBestEvent' && !fromEvents) problems.push(p('STYLE_BEST_NEEDS_EVENTS'));
  return problems;
}

/** Everything that keeps a rule from being used. Empty = valid. */
export function ruleProblems(rule: LineupRule): RuleProblem[] {
  const problems: RuleProblem[] = [];
  if (!rule.name?.trim()) problems.push({code: 'NAME_MISSING'});
  if (!rule.meeting) problems.push({code: 'MEETING_MISSING'});
  if (!isPositiveInt(rule.target?.event)) problems.push({code: 'TARGET_INVALID'});
  if (!rule.rounds?.length) problems.push({code: 'ROUNDS_MISSING'});
  const heats = new Set<number>();
  (rule.rounds ?? []).forEach((round, i) => problems.push(...roundProblems(rule, round, i, heats)));
  return problems;
}

/** Event of a round's source heat: `from.event`, else the target event. */
export function sourceEventOf(rule: LineupRule, round: LineupRound): number {
  return round.from.event ?? rule.target?.event;
}

/** The round that fills `heat` of the rule's target event. */
export function roundForHeat(rule: LineupRule, heat: number): LineupRound | undefined {
  return rule.rounds.find(r => r.heat === heat);
}

/** Rounds built from the given heat of `event` (offered after that heat finished). */
export function roundsAfterHeat(rule: LineupRule, event: number, heat: number): LineupRound[] {
  return rule.rounds.filter(r => r.from.heat === heat && sourceEventOf(rule, r) === event);
}

export function createRulesFile(rules: LineupRule[] = []): LineupRulesFile {
  return {format: LINEUP_RULES_FORMAT, version: LINEUP_RULES_VERSION, rules};
}

export interface ParsedRulesFile {
  file?: LineupRulesFile;
  error?: string;
  /** Rules that were dropped (no id, meeting, target or rounds). */
  warnings: string[];
}

function cleanRound(raw: Record<string, unknown>): LineupRound {
  const from = (raw['from'] ?? {}) as Record<string, unknown>;
  const numbers = (v: unknown) => Array.isArray(v) ? v.filter(n => typeof n === 'number') : undefined;
  const round: LineupRound = {
    heat: raw['heat'] as number,
    from: {},
    score: raw['score'] as LineupRound['score'],
    lanes: raw['lanes'] as LineupRound['lanes'],
    style: raw['style'] as LineupRound['style'],
  };
  if (numbers(from['events'])) round.from.events = numbers(from['events']);
  if (typeof from['heat'] === 'number') round.from.heat = from['heat'];
  if (typeof from['event'] === 'number') round.from.event = from['event'];
  if (typeof raw['take'] === 'number') round.take = raw['take'];
  if (typeof raw['drop'] === 'number') round.drop = raw['drop'];
  if (numbers(raw['laneOrder'])) round.laneOrder = numbers(raw['laneOrder']);
  return round;
}

/**
 * Reads a stored or imported rules file: checks the envelope and keeps only known fields. Rules with problems are
 * kept (the editor shows them); rules without the basic structure are dropped with a warning.
 */
export function parseRulesFile(raw: unknown): ParsedRulesFile {
  const value = raw as Partial<LineupRulesFile> | null;
  if (!value || typeof value !== 'object' || value.format !== LINEUP_RULES_FORMAT || !Array.isArray(value.rules)) {
    return {error: 'not a start list rules file', warnings: []};
  }
  if (typeof value.version !== 'number' || value.version > LINEUP_RULES_VERSION) {
    return {error: `unsupported version ${value.version}`, warnings: []};
  }
  const warnings: string[] = [];
  const rules: LineupRule[] = [];
  value.rules.forEach((r, i) => {
    const rule = r as unknown as Record<string, unknown>;
    const target = rule?.['target'] as {event?: unknown} | undefined;
    if (!rule || typeof rule['id'] !== 'string' || typeof rule['meeting'] !== 'string' ||
      typeof target?.event !== 'number' || !Array.isArray(rule['rounds'])) {
      warnings.push(`rule ${i + 1} dropped: id, meeting, target or rounds missing`);
      return;
    }
    rules.push({
      id: rule['id'] as string,
      meeting: rule['meeting'] as string,
      name: typeof rule['name'] === 'string' ? rule['name'] : '',
      target: {event: target.event},
      rounds: (rule['rounds'] as Record<string, unknown>[]).filter(x => x && typeof x === 'object').map(cleanRound),
    });
  });
  const file = createRulesFile(rules);
  const sync = cleanSyncStates(value.sync);
  if (Object.keys(sync).length) file.sync = sync;
  return {file, warnings};
}

// --- editor helpers ----------------------------------------------------------------------------------

/** "3, 7 12;18" → [3, 7, 12, 18] (positive integers, in order, without duplicates). */
export function parseNumberList(text: string): number[] {
  const numbers = text.split(/[\s,;]+/).filter(Boolean).map(Number).filter(n => Number.isInteger(n) && n > 0);
  return [...new Set(numbers)];
}

/**
 * Rules from an imported file, moved to the given meeting and target event with new ids (a rule file from another
 * meeting is a template; its source events must be checked in the editor).
 */
export function retargetRules(rules: LineupRule[], meeting: string, event: number, newId: () => string): LineupRule[] {
  return rules.map(rule => ({...structuredClone(rule), id: newId(), meeting, target: {event}}));
}
