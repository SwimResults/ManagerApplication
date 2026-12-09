import {Start} from '@swimresults/angular';
import {exampleRule, LineupRule} from '../model/lineup-rule';
import {
  athleteKey, diffLineup, pointsOfStart, proposeLineup, rankCandidates, RuleData, seedingOrder, toLineupEntries
} from './lineup-propose.functions';

const ns = (seconds: number) => Math.round(seconds * 1e9);
const id = (name: string) => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(16).padStart(24, 'a');

interface StartSpec {
  event: number;
  heat?: number;
  lane?: number;
  name: string;
  time?: number;
  points?: number;
  style?: string;
  dq?: boolean;
}

function start(s: StartSpec): Start {
  return {
    _id: id(`${s.event}/${s.heat}/${s.name}`), meeting: 'M26', event: s.event, heat_number: s.heat ?? 1, lane: s.lane ?? 1,
    athlete: id(s.name), athlete_name: s.name, athlete_year: 2010, athlete_team: '0'.repeat(24), athlete_team_name: 'SV Test',
    points: s.points, style: s.style,
    results: s.time ? [{result_type: 'result_list', time: ns(s.time), added_at: '2026-06-01T10:00:00Z'}] : [],
    disqualification: s.dq ? {type: 'DSQ', reason: 'SW 6.5'} : {},
  } as unknown as Start;
}

const EVENTS = {
  3: {number: 3, distance: 100, styleKey: 'FREESTYLE', genderKey: 'FEMALE'},
  7: {number: 7, distance: 100, styleKey: 'BACKSTROKE', genderKey: 'FEMALE'},
  12: {number: 12, distance: 100, styleKey: 'BREASTSTROKE', genderKey: 'FEMALE'},
  40: {number: 40, distance: 100, styleKey: undefined, genderKey: 'FEMALE'},
};

function data(starts: Start[]): RuleData {
  const byEvent: Record<number, Start[]> = {};
  starts.forEach(s => (byEvent[s.event ?? 0] ??= []).push(s));
  return {events: EVENTS, starts: byEvent, course: 'LCM', date: '2026-06-01', firstLane: 1, laneCount: 8};
}

const RULE: LineupRule = {id: 'r1', name: 'Punkte-Battle weiblich', ...exampleRule('M26', 40, [3, 7, 12])};
const NAMES = ['Anna', 'Berta', 'Clara', 'Dora', 'Emma', 'Frieda', 'Greta', 'Hanna', 'Ida', 'Jule'];

describe('lineup proposal', () => {
  describe('qualification (heat 1)', () => {
    // points from the API: Anna 800 … Jule 350; everyone also swam a worse second event
    const qualifying = NAMES.flatMap((name, i) => [
      start({event: i % 2 ? 7 : 12, name, points: 800 - i * 50}),
      start({event: 3, name, points: 300 - i}),
    ]);

    it('takes the best 8 by best points and seeds them from the middle', () => {
      const p = proposeLineup(RULE, 1, data(qualifying));
      expect(p.problems).toEqual([]);
      expect(p.tie).toBeUndefined();
      expect(p.ranked.map(c => c.score)).toEqual([800, 750, 700, 650, 600, 550, 500, 450, 400, 350]);
      expect(p.dropped.map(c => c.name)).toEqual(['Ida', 'Jule']);
      // lanes 4 5 3 6 2 7 1 8 by rank
      expect(p.entries.map(e => `${e.lane}:${e.name}`)).toEqual(
        ['1:Greta', '2:Emma', '3:Clara', '4:Anna', '5:Berta', '6:Dora', '7:Frieda', '8:Hanna']);
    });

    it('gives each athlete the style of their best event', () => {
      const p = proposeLineup(RULE, 1, data(qualifying));
      expect(p.entries.find(e => e.name === 'Anna')!.styleKey).toBe('BREASTSTROKE');
      expect(p.entries.find(e => e.name === 'Berta')!.styleKey).toBe('BACKSTROKE');
      expect(p.entries.find(e => e.name === 'Anna')!.sourceEvent).toBe(12);
      expect(toLineupEntries(p).find(e => e.athlete_name === 'Anna')).toEqual(jasmine.objectContaining(
        {lane: 4, athlete: id('Anna'), style: 'BREASTSTROKE'}));
    });

    it('sums points with sumPoints', () => {
      const rule = {...RULE, rounds: [{...RULE.rounds[0], score: 'sumPoints' as const}]};
      expect(proposeLineup(rule, 1, data(qualifying)).ranked[0].score).toBe(1100);
    });

    it('computes points from times with the event style when the API has none', () => {
      const d = data([
        start({event: 3, name: 'Free', time: 60}),
        start({event: 7, name: 'Back', time: 60}),
        start({event: 7, name: 'Out', time: 61, dq: true}),
      ]);
      const p = proposeLineup(RULE, 1, d);
      // 60 s backstroke is worth more than 60 s freestyle
      expect(p.ranked.map(c => c.name)).toEqual(['Back', 'Free', 'Out']);
      expect(p.ranked[2].score).toBeUndefined();
      expect(p.problems).toContain('UNSCORED_ADVANCE');
      expect(p.problems).toContain('FEWER_THAN_TAKE');
      expect(pointsOfStart(start({event: 7, name: 'X', time: 60, points: 999}), EVENTS[7], d)).toBe(999);
      expect(pointsOfStart(start({event: 7, name: 'X', time: 60}), EVENTS[7], {course: undefined})).toBeUndefined();
    });

    it('reports a tie at the cut and resolves it with the operator\'s choice', () => {
      const tied = [...qualifying, start({event: 7, name: 'Kim', points: 450})]; // equal to Hanna (8th)
      const p = proposeLineup(RULE, 1, data(tied));
      expect(p.tie).toEqual(jasmine.objectContaining({score: 450, places: 1}));
      expect(p.tie!.candidates.map(c => c.name)).toEqual(['Hanna', 'Kim']);
      expect(p.entries).toEqual([]);

      const resolved = proposeLineup(RULE, 1, data(tied), [athleteKey(start({event: 7, name: 'Kim'}))]);
      expect(resolved.tie).toBeUndefined();
      expect(resolved.entries.map(e => e.name)).toContain('Kim');
      expect(resolved.dropped.map(c => c.name)).toEqual(['Hanna', 'Ida', 'Jule']);
      // a choice of the wrong size doesn't resolve it
      expect(proposeLineup(RULE, 1, data(tied), []).tie).toBeDefined();
    });
  });

  describe('elimination (heat 2 from heat 1)', () => {
    const lanes = [4, 5, 3, 6, 2, 7, 1, 8];
    const heat1 = NAMES.slice(0, 8).map((name, i) => start({
      event: 40, heat: 1, lane: lanes[i], name, points: 700 - i * 10, style: i % 2 ? 'BACKSTROKE' : 'BREASTSTROKE',
    }));

    it('drops the 2 lowest and keeps lanes and styles', () => {
      const p = proposeLineup(RULE, 2, data(heat1));
      expect(p.dropped.map(c => c.name)).toEqual(['Greta', 'Hanna']);
      expect(p.entries.map(e => [e.lane, e.name, e.styleKey])).toEqual([
        [2, 'Emma', 'BREASTSTROKE'], [3, 'Clara', 'BREASTSTROKE'], [4, 'Anna', 'BREASTSTROKE'],
        [5, 'Berta', 'BACKSTROKE'], [6, 'Dora', 'BACKSTROKE'], [7, 'Frieda', 'BACKSTROKE'],
      ]);
    });

    it('eliminates disqualified athletes first and asks when two have no score', () => {
      const withDq = heat1.map((s, i) => i === 0 ? start({event: 40, heat: 1, lane: 4, name: 'Anna', time: 70, dq: true}) : s);
      expect(proposeLineup(RULE, 2, data(withDq)).dropped.map(c => c.name)).toEqual(['Hanna', 'Anna']);

      const rule = {...RULE, rounds: RULE.rounds.map(r => r.heat === 2 ? {...r, drop: 1} : r)};
      const twoDq = withDq.map((s, i) => i === 1 ? start({event: 40, heat: 1, lane: 5, name: 'Berta', dq: true}) : s);
      const p = proposeLineup(rule, 2, data(twoDq));
      expect(p.tie).toEqual(jasmine.objectContaining({score: undefined, places: 1}));
    });

    it('scores the heat with each start\'s own style', () => {
      const d = data([
        start({event: 40, heat: 1, lane: 1, name: 'Free', time: 62, style: 'FREESTYLE'}),
        start({event: 40, heat: 1, lane: 2, name: 'Back', time: 62, style: 'BACKSTROKE'}),
      ]);
      const rule = {...RULE, rounds: RULE.rounds.map(r => r.heat === 2 ? {...r, drop: 1} : r)};
      expect(proposeLineup(rule, 2, d).entries.map(e => e.name)).toEqual(['Back']);
    });

    it('diffs against a heat imported with all 8 (LENEX)', () => {
      const imported = heat1.map(s => ({...s, heat_number: 2, style: undefined}) as Start);
      const p = proposeLineup(RULE, 2, data(heat1));
      const rows = diffLineup(imported, toLineupEntries(p));
      expect(rows.filter(r => r.kind === 'removed').map(r => r.name)).toEqual(['Greta', 'Hanna']);
      expect(rows.filter(r => r.kind === 'kept').every(r => !r.moved && r.restyled)).toBeTrue();
      expect(rows.some(r => r.kind === 'new')).toBeFalse();
      expect(diffLineup([], toLineupEntries(p)).every(r => r.kind === 'new')).toBeTrue();
    });

    it('marks removed starts that already have results', () => {
      const swum = start({event: 40, heat: 2, lane: 1, name: 'Greta', time: 65});
      const rows = diffLineup([swum], []);
      expect(rows).toEqual([jasmine.objectContaining({kind: 'removed', name: 'Greta', hasResults: true})]);
    });
  });

  describe('from a heat of another event', () => {
    // event 40 (no style) heat 1 is filled from event 7 (backstroke) heat 2, e.g. a final from a semi-final
    const rule: LineupRule = {...RULE, rounds: [{heat: 1, from: {event: 7, heat: 2}, score: 'points', take: 2, lanes: 'keep', style: 'keep'}]};
    const semi = [
      start({event: 7, heat: 2, lane: 3, name: 'Anna', time: 66}),
      start({event: 7, heat: 2, lane: 4, name: 'Berta', time: 64}),
      start({event: 7, heat: 2, lane: 5, name: 'Clara', time: 61, style: 'BUTTERFLY'}),
      start({event: 7, heat: 1, lane: 4, name: 'Dora', time: 60}),
      start({event: 40, heat: 1, lane: 4, name: 'Emma', time: 50}),
    ];

    it('ranks only that heat, scored with its event, and brings its lanes and style along', () => {
      const p = proposeLineup(rule, 1, data(semi));
      expect(p.ranked.map(c => c.name)).toEqual(['Clara', 'Berta', 'Anna']);
      expect(p.entries.map(e => [e.lane, e.name, e.styleKey])).toEqual([[4, 'Berta', 'BACKSTROKE'], [5, 'Clara', 'BUTTERFLY']]);
    });

    it('sets no own style when the source event has the target event\'s style', () => {
      const d = data(semi);
      d.events = {...EVENTS, 40: {...EVENTS[40], styleKey: 'BACKSTROKE'}};
      expect(proposeLineup(rule, 1, d).entries.map(e => e.styleKey)).toEqual([undefined, 'BUTTERFLY']);
    });

    it('can fill a heat with a lower number than the source heat', () => {
      const final = {...rule, rounds: [{...rule.rounds[0], from: {event: 7, heat: 1}, score: 'time' as const, lanes: 'seeded' as const}]};
      expect(proposeLineup(final, 1, data(semi)).entries.map(e => [e.lane, e.name])).toEqual([[4, 'Dora']]);
    });
  });

  it('style mode "event" clears own styles', () => {
    const rule = {...RULE, rounds: [{...RULE.rounds[0], style: 'event' as const}]};
    const p = proposeLineup(rule, 1, data([start({event: 7, name: 'A', points: 500})]));
    expect(p.entries[0].styleKey).toBeUndefined();
    expect('style' in toLineupEntries(p)[0]).toBeFalse();
  });

  it('fixed lanes follow laneOrder', () => {
    const rule = {...RULE, rounds: [{...RULE.rounds[0], lanes: 'fixed' as const, laneOrder: [8, 1]}]};
    const p = proposeLineup(rule, 1, data([start({event: 7, name: 'A', points: 500}), start({event: 7, name: 'B', points: 400}),
      start({event: 7, name: 'C', points: 300})]));
    expect(p.entries.map(e => `${e.lane}:${e.name}`)).toEqual(['1:B', '8:A']);
    expect(p.problems).toContain('LANES_MISSING');
  });

  it('reports a heat without a round', () => {
    expect(proposeLineup(RULE, 9, data([])).problems).toEqual(['NO_ROUND']);
  });

  it('seeds from the middle for any pool', () => {
    expect(seedingOrder(1, 8)).toEqual([4, 5, 3, 6, 2, 7, 1, 8]);
    expect(seedingOrder(0, 10)).toEqual([4, 5, 3, 6, 2, 7, 1, 8, 0, 9]);
    expect(seedingOrder(1, 5)).toEqual([3, 4, 2, 5, 1]);
    expect(seedingOrder(1, 6)).toEqual([3, 4, 2, 5, 1, 6]);
  });

  it('shares ranks for equal scores', () => {
    const c = (name: string, score?: number) => ({key: name, name, score, start: {} as Start});
    expect(rankCandidates([c('a', 500), c('b', 600), c('c', 500), c('d')], false).map(x => [x.name, x.rank]))
      .toEqual([['b', 1], ['a', 2], ['c', 2], ['d', undefined]]);
    expect(rankCandidates([c('a', 61), c('b', 60)], true).map(x => x.name)).toEqual(['b', 'a']);
  });

  it('identifies athletes by id, else by name and year', () => {
    expect(athleteKey(start({event: 1, name: 'A'}))).toBe(`id:${id('A')}`);
    expect(athleteKey({athlete: '0'.repeat(24), athlete_name: ' Anna  Muster ', athlete_year: 2011} as Start)).toBe('name:anna muster/2011');
  });
});
