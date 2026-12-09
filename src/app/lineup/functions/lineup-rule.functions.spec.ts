import {exampleRule, LineupRound, LineupRule} from '../model/lineup-rule';
import {
  createRulesFile, parseNumberList, parseRulesFile, retargetRules, roundForHeat, roundsAfterHeat, ruleProblems
} from './lineup-rule.functions';

const RULE: LineupRule = {id: 'r1', name: 'Battle', ...exampleRule('M26', 40, [3, 7])};

function withRound(index: number, change: Partial<LineupRound>): LineupRule {
  return {...RULE, rounds: RULE.rounds.map((r, i) => i === index ? {...r, ...change} : r)};
}

const codes = (rule: LineupRule) => ruleProblems(rule).map(p => p.round === undefined ? p.code : `${p.round}:${p.code}`);

describe('lineup rules', () => {
  it('accepts the example rule', () => {
    expect(ruleProblems(RULE)).toEqual([]);
  });

  it('finds problems of the rule and its rounds', () => {
    expect(codes({...RULE, name: ' ', target: {event: 0}, rounds: []})).toEqual(['NAME_MISSING', 'TARGET_INVALID', 'ROUNDS_MISSING']);
    expect(codes(withRound(1, {heat: 1}))).toContain('1:HEAT_TWICE');
    expect(codes(withRound(0, {from: {events: [3], heat: 1}}))).toContain('0:SOURCE_ONE');
    expect(codes(withRound(0, {from: {events: [40]}}))).toContain('0:SOURCE_IS_TARGET');
    expect(codes(withRound(1, {from: {heat: 2}}))).toContain('1:SOURCE_HEAT_INVALID');
    expect(codes(withRound(0, {score: 'points'}))).toContain('0:SCORE_NEEDS_HEAT');
    expect(codes(withRound(1, {score: 'bestPoints'}))).toContain('1:SCORE_NEEDS_EVENTS');
    expect(codes(withRound(1, {take: 4}))).toContain('1:TAKE_AND_DROP');
    expect(codes(withRound(1, {drop: -1}))).toContain('1:COUNT_INVALID');
    expect(codes(withRound(0, {lanes: 'keep'}))).toContain('0:LANES_KEEP_NEEDS_HEAT');
    expect(codes(withRound(0, {lanes: 'fixed', laneOrder: [1, 1]}))).toContain('0:LANE_ORDER_INVALID');
    expect(codes(withRound(0, {style: 'keep'}))).toContain('0:STYLE_KEEP_NEEDS_HEAT');
    expect(codes(withRound(1, {style: 'fromBestEvent'}))).toContain('1:STYLE_BEST_NEEDS_EVENTS');
  });

  it('accepts any heat of another event as source, but only earlier heats of the target event', () => {
    expect(codes(withRound(1, {from: {event: 20, heat: 2}}))).toEqual([]);
    expect(codes(withRound(1, {from: {event: 20, heat: 5}}))).toEqual([]);
    expect(codes(withRound(1, {from: {event: 40, heat: 2}}))).toContain('1:SOURCE_HEAT_INVALID');
    expect(codes(withRound(1, {from: {event: 40, heat: 1}}))).toEqual([]);
    expect(codes(withRound(1, {from: {event: 0, heat: 1}}))).toContain('1:SOURCE_HEAT_EVENT_INVALID');
    expect(codes(withRound(0, {from: {events: [3], event: 20}}))).toContain('0:SOURCE_HEAT_EVENT_INVALID');
  });

  it('finds rounds by heat and by source heat', () => {
    expect(roundForHeat(RULE, 2)?.from.heat).toBe(1);
    expect(roundsAfterHeat(RULE, 40, 2).map(r => r.heat)).toEqual([3]);
    expect(roundsAfterHeat(RULE, 40, 3)).toEqual([]);
    expect(roundsAfterHeat(RULE, 20, 2)).toEqual([]);
    const fromOther = withRound(1, {from: {event: 20, heat: 2}});
    expect(roundsAfterHeat(fromOther, 20, 2).map(r => r.heat)).toEqual([2]);
    expect(roundsAfterHeat(fromOther, 40, 1)).toEqual([]);
  });

  it('reads a stored file and keeps only known fields', () => {
    const raw = JSON.parse(JSON.stringify(createRulesFile([RULE])));
    raw.rules[0].rounds[0].unknown = true;
    raw.rules.push({id: 'broken'});
    const parsed = parseRulesFile(raw);
    expect(parsed.file!.rules).toEqual([RULE]);
    expect(parsed.warnings.length).toBe(1);
    const other = withRound(1, {from: {event: 20, heat: 2}});
    expect(parseRulesFile(JSON.parse(JSON.stringify(createRulesFile([other])))).file!.rules).toEqual([other]);
  });

  it('rejects other files and newer versions', () => {
    expect(parseRulesFile({format: 'swimresults-display', version: 1, profiles: []}).error).toBeDefined();
    expect(parseRulesFile({...createRulesFile(), version: 99}).error).toContain('version');
    expect(parseRulesFile(null).error).toBeDefined();
  });
});

describe('lineup rule editor helpers', () => {
  it('parses event lists', () => {
    expect(parseNumberList('3, 7 12;18, 7, x, -1, 0')).toEqual([3, 7, 12, 18]);
    expect(parseNumberList('')).toEqual([]);
  });

  it('moves imported rules to the current meeting and event', () => {
    let n = 0;
    const [moved] = retargetRules([RULE], 'NEW26', 55, () => `new-${++n}`);
    expect([moved.id, moved.meeting, moved.target.event]).toEqual(['new-1', 'NEW26', 55]);
    expect(moved.rounds).toEqual(RULE.rounds);
    expect(RULE.meeting).toBe('M26');
  });
});
