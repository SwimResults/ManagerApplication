import {getLiveTableRows} from './live-timing.functions';
import {createEmptyCompetitor, createEmptyCurrentHeat} from '../service/timing-state.service';

describe('getLiveTableRows', () => {
  it('takes names from the start list when the timing system sends none (OMEGA)', () => {
    const heat = createEmptyCurrentHeat();
    const competitor = createEmptyCompetitor(2);
    competitor.splits.set(50, 300000);
    competitor.lap = 1;
    competitor.lapM = 50;
    heat.competitors.set(2, competitor);

    const rows = getLiveTableRows(heat, [{lane: 1, name: 'Anna Müller', team: 'SC Aue'}, {lane: 2, name: 'Ben Schmidt'}]);

    expect(rows.map(r => [r.lane, r.name, r.team, r.lapM])).toEqual([[1, 'Anna Müller', 'SC Aue', 0], [2, 'Ben Schmidt', '', 50]]);
    expect(rows[1].splits.get(50)).toBe(300000);
    expect(rows[0].splits.size).toBe(0);
  });

  it('prefers the names the timing system sends', () => {
    const heat = createEmptyCurrentHeat();
    const competitor = createEmptyCompetitor(1);
    competitor.first_name = 'Anna';
    competitor.last_name = 'Müller-Lang';
    competitor.team = 'SV Zwickau';
    heat.competitors.set(1, competitor);

    const rows = getLiveTableRows(heat, [{lane: 1, name: 'Anna Müller', team: 'SC Aue'}]);

    expect(rows.map(r => [r.name, r.team])).toEqual([['Anna Müller-Lang', 'SV Zwickau']]);
  });

  it('is empty without timing data and start list', () => {
    expect(getLiveTableRows(createEmptyCurrentHeat(), [])).toEqual([]);
  });
});
