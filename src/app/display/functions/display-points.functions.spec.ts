import {baseTimeOf, baseTimeTableFor, pointsEventKey, pointsFor, worldAquaticsPoints} from './display-points.functions';
import {BaseTimeTable} from '../model/points-base-times';
import {buildDisplayLanes, pointsContextOf} from './display-model.functions';
import {CurrentHeatModel} from '../../core/model/current-heat.model';

const ALGE = (seconds: number) => Math.round(seconds * 10000);
const LCM_MEETING = {id: 'M', name: 'M', course: 'LCM' as const, date: '2026-06-01T08:00:00Z'};
const FREE_100_W = {distance: 100, styleKey: 'FREESTYLE', genderKey: 'FEMALE'};

describe('display-points', () => {
  it('builds table keys for individual events and relays', () => {
    expect(pointsEventKey(FREE_100_W)).toBe('100 FREESTYLE');
    expect(pointsEventKey({distance: 200, relayDistance: '4x50', styleKey: 'medley'})).toBe('4x50 MEDLEY');
    expect(pointsEventKey({distance: 400, relayDistance: '4 × 100m', styleKey: 'FREESTYLE'})).toBe('4x100 FREESTYLE');
    expect(pointsEventKey({distance: 100, styleKey: ''})).toBeUndefined();
    expect(pointsEventKey({distance: 0, styleKey: 'FREESTYLE'})).toBeUndefined();
  });

  it('picks the table valid on the date, else the newest before it, else the oldest', () => {
    const table = (validFrom: string, validTo: string) =>
      ({course: 'SCM', name: validFrom, validFrom, validTo, times: {MALE: {}, FEMALE: {}, MIXED: {}}}) as BaseTimeTable;
    const tables = [table('2025-09-01', '2026-08-31'), table('2026-09-01', '2027-08-31')];
    expect(baseTimeTableFor('SCM', '2026-11-29T09:00:00Z', tables)?.name).toBe('2026-09-01');
    expect(baseTimeTableFor('SCM', '2026-03-01', tables)?.name).toBe('2025-09-01');
    expect(baseTimeTableFor('SCM', '2030-01-01', tables)?.name).toBe('2026-09-01');
    expect(baseTimeTableFor('SCM', '2020-01-01', tables)?.name).toBe('2025-09-01');
    expect(baseTimeTableFor('LCM', '2026-01-01', tables)).toBeUndefined();
  });

  it('finds the 2026 base times', () => {
    const scm = baseTimeTableFor('SCM', '2026-11-29');
    const lcm = baseTimeTableFor('LCM', '2026-06-01');
    expect(baseTimeOf(FREE_100_W, scm)).toBe(ALGE(49.93));
    expect(baseTimeOf(FREE_100_W, lcm)).toBe(ALGE(51.71));
    expect(baseTimeOf({distance: 1500, styleKey: 'FREESTYLE', genderKey: 'MALE'}, lcm)).toBe(ALGE(870.67));
    expect(baseTimeOf({distance: 200, relayDistance: '4x50', styleKey: 'MEDLEY', genderKey: 'MIXED'}, scm)).toBe(ALGE(95.15));
    // 100 IM and 4x50 relays only exist on short course
    expect(baseTimeOf({distance: 100, styleKey: 'MEDLEY', genderKey: 'MALE'}, lcm)).toBeUndefined();
    expect(baseTimeOf({distance: 100, styleKey: 'FREESTYLE', genderKey: 'MIXED'}, scm)).toBeUndefined();
    expect(baseTimeOf({distance: 25, styleKey: 'FREESTYLE', genderKey: 'FEMALE'}, scm)).toBeUndefined();
  });

  it('calculates 1000 · (B / T)³, truncated', () => {
    const base = ALGE(51.71);
    expect(worldAquaticsPoints(base, base)).toBe(1000);
    // 1000 · (51.71 / 60.00)³ = 640.13…
    expect(worldAquaticsPoints(ALGE(60), base)).toBe(640);
    // faster than the base time: more than 1000
    expect(worldAquaticsPoints(ALGE(51), base)).toBe(1042);
    // the swim time counts in hundredths (60.009 → 60.00)
    expect(worldAquaticsPoints(600090, base)).toBe(640);
    expect(worldAquaticsPoints(0, base)).toBeUndefined();
  });

  it('matches the World Aquatics points tables at whole points', () => {
    // 50m freestyle women LCM: base 23.61. Exactly 500 points: 23.61 / ∛0.5 = 29.7466… → 29.74 gives 500, 29.75 gives 499.
    const base = ALGE(23.61);
    expect(worldAquaticsPoints(ALGE(29.74), base)).toBe(500);
    expect(worldAquaticsPoints(ALGE(29.75), base)).toBe(499);
  });

  it('gives points only for finished lanes without a status', () => {
    expect(pointsFor(undefined, pointsContextOf({...FREE_100_W, number: 1, style: '', isFinal: false, isPrelim: false, fullName: '', source: 'api'}, LCM_MEETING))).toBeUndefined();

    const heat: CurrentHeatModel = {event: 1, heat: 1, distance: 100, laps: 2, style: '', runningTime: -1, competitors: new Map()};
    const competitor = (lane: number, time: number) => {
      heat.competitors.set(lane, {splits: new Map([[50, time / 2], [100, time]]), lap: 2, lapM: 100} as never);
    };
    competitor(1, ALGE(60));
    competitor(2, ALGE(51.71));
    competitor(3, ALGE(65));
    const event = {...FREE_100_W, number: 1, style: 'Freistil', isFinal: false, isPrelim: false, fullName: '', source: 'api' as const};
    const lanes = buildDisplayLanes(heat, [
      {lane: 1, name: 'A'}, {lane: 2, name: 'B'}, {lane: 3, name: 'C', status: 'dq'}, {lane: 4, name: 'D'},
    ], {firstLane: 1, laneCount: 4, nameSource: 'apiOnly', raceDistance: 100, points: pointsContextOf(event, LCM_MEETING)});
    expect(lanes.map(l => l.points)).toEqual([640, 1000, undefined, undefined]);

    // timing events have no style/gender key, meetings without a course get no points
    expect(pointsContextOf({...event, styleKey: undefined}, LCM_MEETING)).toBeUndefined();
    expect(pointsContextOf(event, {...LCM_MEETING, course: undefined})).toBeUndefined();
    expect(pointsContextOf(event, undefined)).toBeUndefined();
    expect(pointsContextOf(event, {...LCM_MEETING, course: 'SCM'})?.table?.name).toBe('SCM 2026');
  });
});
