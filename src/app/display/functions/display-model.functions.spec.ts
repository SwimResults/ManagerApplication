import {MeetingEvent, Start} from '@swimresults/angular';
import {CurrentHeatModel} from '../../core/model/current-heat.model';
import {State} from '../../core/model/state.model';
import {createEmptyCompetitor, createEmptyCurrentHeat} from '../../core/service/timing-state.service';
import {DisplayEvent} from '../model/display-model';
import {
  buildDisplayLanes, buildDisplayModel, DisplayStart, eventsAfter, nextHeatInEvent, plannedStartOf, pointsContextOf,
  raceDistanceOf, timingDisplayEvent, toDisplayEvent, toDisplayStart, Translator
} from './display-model.functions';

const t: Translator = (key, fallback) => ({
  'COMMON.STYLE.FREESTYLE.NAME': 'Freistil',
  'COMMON.STYLE.BACKSTROKE.NAME': 'Rücken',
  'COMMON.GENDER.FEMALE.NAME': 'weiblich',
  'DISPLAY.EVENT.FINAL': 'Finale',
} as Record<string, string>)[key] ?? fallback;

function heat(setup: (h: CurrentHeatModel) => void = () => {}): CurrentHeatModel {
  const h = createEmptyCurrentHeat();
  h.event = 3;
  h.heat = 2;
  h.distance = 100;
  setup(h);
  return h;
}

function competitor(h: CurrentHeatModel, lane: number, first: string, last: string, splits: [number, number][] = [], team = '') {
  const c = createEmptyCompetitor(lane);
  c.first_name = first;
  c.last_name = last;
  c.team = team;
  splits.forEach(([m, time]) => c.splits.set(m, time));
  c.lapM = splits.length ? splits[splits.length - 1][0] : 0;
  c.lap = splits.length;
  h.competitors.set(lane, c);
}

/** Only plain objects, arrays and primitives (no Map, no class instances), so the model survives IPC. */
function isPlainJson(value: unknown): boolean {
  if (value === null || ['string', 'number', 'boolean', 'undefined'].includes(typeof value)) return true;
  if (Array.isArray(value)) return value.every(isPlainJson);
  return Object.getPrototypeOf(value) === Object.prototype && Object.values(value as object).every(isPlainJson);
}

const START_1: DisplayStart = {lane: 1, name: 'Anna Müller', year: 2012, team: 'SC Aue', registrationTime: 640000};
const START_2: DisplayStart = {lane: 2, name: 'Ben Schmidt', year: 2011, team: 'SV Zwickau'};
const API_EVENT: DisplayEvent = {
  number: 3, distance: 100, style: 'Freistil', isFinal: false, isPrelim: false, fullName: '100m Freistil', source: 'api'
};
const LANES = {firstLane: 1, laneCount: 4, nameSource: 'timingFirst' as const, raceDistance: 100};

describe('display model functions', () => {
  describe('toDisplayEvent', () => {
    it('builds the translated full name with final', () => {
      const event = {
        number: 7, distance: 100, gender: 'FEMALE', style: {name: 'FREESTYLE'}, name_extension: 'Jg. 2012',
        final: {is_final: true}
      } as MeetingEvent;
      const result = toDisplayEvent(event, t);
      expect(result.fullName).toBe('100m Freistil Jg. 2012 weiblich Finale');
      expect(result.isFinal).toBeTrue();
      expect(result.style).toBe('Freistil');
      expect(result.source).toBe('api');
    });

    it('uses relay distance, the final name and untranslated fallbacks', () => {
      const event = {
        number: 8, distance: 200, relay_distance: '4x50', style: {name: 'MEDLEY'}, final: {is_final: true, name: 'A-Finale'}
      } as MeetingEvent;
      expect(toDisplayEvent(event, t).fullName).toBe('4x50 MEDLEY A-Finale');
    });
  });

  it('timingDisplayEvent uses style and distance from the timing system', () => {
    expect(timingDisplayEvent(heat(h => h.style = 'Freistil'))!.fullName).toBe('100m Freistil');
    expect(timingDisplayEvent(heat(h => h.style = '100m Freistil'))!.fullName).toBe('100m Freistil');
    expect(timingDisplayEvent(heat(h => h.event = 0))).toBeUndefined();
  });

  it('toDisplayStart converts registration time and disqualification', () => {
    const raw = {
      _id: 'x', lane: 4, athlete_name: 'Anna Müller', athlete_year: 2012, athlete_team_name: 'SC Aue', heat_number: 1,
      results: [{result_type: 'registration', time: 62_340_000_000, added_at: '2026-01-01T00:00:00Z'}],
      disqualification: {type: 'DSQ', reason: 'SW 7.6'}
    } as unknown as Start;
    expect(toDisplayStart(raw)).toEqual({
      lane: 4, name: 'Anna Müller', year: 2012, team: 'SC Aue', registrationTime: 623400, points: undefined,
      status: 'dq', isRelay: false, styleKey: undefined, style: undefined
    });
    expect(toDisplayStart({...raw, style: 'BACKSTROKE'} as Start, t)).toEqual(jasmine.objectContaining({styleKey: 'BACKSTROKE', style: 'Rücken'}));
    expect(toDisplayStart({...raw, lane: 0} as Start)).toBeUndefined();
    expect(toDisplayStart({...raw, disqualification: {type: 'DNS'}} as unknown as Start)!.status).toBe('dns');
  });

  it('plannedStartOf ignores Go zero times', () => {
    expect(plannedStartOf([{heat: {start_estimation: '0001-01-01T00:00:00Z'}} as Start])).toBeUndefined();
    expect(plannedStartOf([{heat: {start_estimation: '2026-11-29T10:00:00Z', start_delay_estimation: '2026-11-29T10:05:00Z'}} as Start]))
      .toBe('2026-11-29T10:05:00Z');
  });

  it('selects the next heat in the event and the following events', () => {
    expect(nextHeatInEvent(2, 3)).toBe(3);
    expect(nextHeatInEvent(3, 3)).toBeNull();
    expect(nextHeatInEvent(1, undefined)).toBeNull();
    expect(eventsAfter(3, [5, 1, 4, 3, 4])).toEqual([4, 5]);
  });

  describe('buildDisplayLanes', () => {
    it('includes empty pool lanes and lanes outside the pool range', () => {
      const lanes = buildDisplayLanes(heat(), [START_1, {...START_2, lane: 6}], LANES);
      expect(lanes.map(l => l.lane)).toEqual([1, 2, 3, 4, 6]);
      expect(lanes.map(l => l.empty)).toEqual([false, true, true, true, false]);
    });

    it('takes names from the API when the timing system sends none', () => {
      const lanes = buildDisplayLanes(heat(h => competitor(h, 1, '', '', [[50, 300000]])), [START_1], LANES);
      expect(lanes[0]).toEqual(jasmine.objectContaining({
        name: 'Anna Müller', firstName: 'Anna', lastName: 'Müller', team: 'SC Aue', year: 2012, source: {name: 'api'}
      }));
      expect(lanes[0].lastSplit).toBe(300000);
    });

    it('lets timing data override API data field by field (timingFirst)', () => {
      const lanes = buildDisplayLanes(heat(h => competitor(h, 1, 'Anne', 'Mueller')), [START_1], LANES);
      expect(lanes[0]).toEqual(jasmine.objectContaining({
        name: 'Anne Mueller', firstName: 'Anne', lastName: 'Mueller', team: 'SC Aue', source: {name: 'timing'}
      }));
    });

    it('respects the other name sources', () => {
      const h = heat(h => competitor(h, 1, 'Anne', 'Mueller', [], 'Timing Club'));
      expect(buildDisplayLanes(h, [START_1], {...LANES, nameSource: 'apiFirst'})[0].name).toBe('Anna Müller');
      expect(buildDisplayLanes(h, [], {...LANES, nameSource: 'apiFirst'})[0].name).toBe('Anne Mueller');
      expect(buildDisplayLanes(h, [], {...LANES, nameSource: 'apiOnly'})[0].name).toBe('');
      const timingOnly = buildDisplayLanes(h, [START_1], {...LANES, nameSource: 'timingOnly'})[0];
      expect(timingOnly.team).toBe('Timing Club');
      expect(timingOnly.year).toBeUndefined();
    });

    it('ignores stale timing names of the previous heat', () => {
      const h = heat(h => competitor(h, 1, 'Old', 'Name', [], 'Old Club'));
      const lane = buildDisplayLanes(h, [START_1], {...LANES, staleTimingNames: {1: 'Old Name'}})[0];
      expect(lane.name).toBe('Anna Müller');
      expect(lane.team).toBe('SC Aue');
    });

    it('splits a manual full name in first_name', () => {
      const lane = buildDisplayLanes(heat(h => competitor(h, 2, 'Ben Schmidt', '')), [], LANES)[1];
      expect(lane).toEqual(jasmine.objectContaining({name: 'Ben Schmidt', firstName: 'Ben', lastName: 'Schmidt'}));
    });

    it('does not split relay team names from the API', () => {
      const lane = buildDisplayLanes(heat(), [{lane: 1, name: 'SC Aue I', isRelay: true}], LANES)[0];
      expect(lane.firstName).toBeUndefined();
      expect(lane.lastName).toBeUndefined();
    });

    it('sets final time, finished and differences', () => {
      const lanes = buildDisplayLanes(heat(h => {
        competitor(h, 1, '', '', [[50, 300000], [100, 630000]]);
        competitor(h, 2, '', '', [[50, 290000], [100, 610000]]);
        competitor(h, 3, '', '', [[50, 310000]]);
      }), [START_1, START_2], LANES);
      expect(lanes[0]).toEqual(jasmine.objectContaining({
        finished: true, finalTime: 630000, diffToRegistration: -10000, diffToLeader: 20000, currentMeter: 100, lap: 2
      }));
      expect(lanes[1]).toEqual(jasmine.objectContaining({finished: true, finalTime: 610000, diffToLeader: 0}));
      expect(lanes[1].diffToRegistration).toBeUndefined();
      expect(lanes[2]).toEqual(jasmine.objectContaining({finished: false, lastSplit: 310000, currentMeter: 50}));

      const dq = buildDisplayLanes(heat(h => {
        competitor(h, 1, '', '', [[100, 600000]]);
        competitor(h, 2, '', '', [[100, 610000]]);
      }), [{...START_1, status: 'dq'}, START_2], LANES);
      expect(dq[0].diffToLeader).toBeUndefined();
      expect(dq[0].diffToRegistration).toBeUndefined();
      expect(dq[1].diffToLeader).toBe(0);
      expect(lanes[2].finalTime).toBeUndefined();
    });
  });

  it('raceDistanceOf falls back to the API and, for snapshots, to the furthest split', () => {
    const h = heat(h => { h.distance = 0; competitor(h, 1, '', '', [[100, 1], [200, 2]]); });
    expect(raceDistanceOf(h, API_EVENT, false)).toBe(100);
    expect(raceDistanceOf(h, undefined, false)).toBe(0);
    expect(raceDistanceOf(h, undefined, true)).toBe(200);
  });

  describe('buildDisplayModel', () => {
    it('works with timing data only (no meeting, no API)', () => {
      const model = buildDisplayModel({
        version: 1,
        timing: {heat: heat(h => { h.style = 'Freistil'; competitor(h, 1, 'Anna', 'Müller'); }), state: State.READY},
      });
      expect(model.event!.fullName).toBe('100m Freistil');
      expect(model.event!.source).toBe('timing');
      expect(model.heat).toEqual({number: 2, count: undefined, plannedStart: undefined});
      expect(model.phase).toBe('ready');
      expect(model.lanes.length).toBe(8);
      expect(model.lanes[0].name).toBe('Anna Müller');
      expect(model.result).toBeUndefined();
      expect(isPlainJson(model)).toBeTrue();
    });

    it('uses API event, heat count and lane setup', () => {
      const model = buildDisplayModel({
        version: 2,
        timing: {heat: heat(), state: State.RUNNING},
        firstLane: undefined, laneCount: 6,
        current: {event: API_EVENT, heatCount: 4, plannedStart: '2026-11-29T10:00:00Z', starts: [START_1]},
      });
      expect(model.event).toBe(API_EVENT);
      expect(model.heat).toEqual({number: 2, count: 4, plannedStart: '2026-11-29T10:00:00Z'});
      expect(model.phase).toBe('running');
      expect(model.firstLane).toBe(1);
      expect(model.lanes.map(l => l.lane)).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('supports pools whose lanes start at 0', () => {
      const model = buildDisplayModel({version: 1, timing: {heat: heat(), state: State.READY}, firstLane: 0, laneCount: 10});
      expect(model.firstLane).toBe(0);
      expect(model.lanes.map(l => l.lane)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    });

    it('builds the sorted result from the finish snapshot and marks the heat finished', () => {
      const snapshot = heat(h => {
        competitor(h, 1, 'Anna', 'Müller', [[50, 300000], [100, 630000]]);
        competitor(h, 2, 'Ben', 'Schmidt', [[50, 290000], [100, 610000]]);
      });
      // ALGE cleared names and splits after the snapshot
      const live = heat(h => { competitor(h, 1, '', ''); competitor(h, 2, '', ''); });
      const model = buildDisplayModel({
        version: 3,
        timing: {heat: live, state: State.READY},
        current: {event: API_EVENT, starts: [START_1, START_2]},
        finish: {heat: snapshot, at: '2026-11-29T10:01:00Z', api: {event: API_EVENT, starts: [START_1, START_2]}},
      });
      expect(model.phase).toBe('finished');
      expect(model.lanes[0].name).toBe('Anna Müller');
      expect(model.result!.event).toBe(3);
      expect(model.result!.eventInfo).toBe(API_EVENT);
      expect(model.result!.sortKey).toBe('finalTime');
      expect(model.result!.lanes.slice(0, 2).map(l => [l.lane, l.rank, l.name])).toEqual([[2, 1, 'Ben Schmidt'], [1, 2, 'Anna Müller']]);
      expect(model.result!.lanes.slice(2).every(l => l.empty)).toBeTrue();
    });

    it('ignores timing names left over from the previous heat in the result, like in the live lanes', () => {
      const snapshot = heat(h => competitor(h, 1, 'Old', 'Name', [[100, 630000]]));
      const model = buildDisplayModel({
        version: 3,
        timing: {heat: snapshot, state: State.READY},
        current: {event: API_EVENT, starts: [START_1]},
        staleTimingNames: {1: 'Old Name'},
        finish: {heat: snapshot, at: '2026-11-29T10:01:00Z', api: {event: API_EVENT, starts: [START_1]}, staleTimingNames: {1: 'Old Name'}},
      });
      expect(model.lanes[0].name).toBe('Anna Müller');
      expect(model.result!.lanes[0].name).toBe('Anna Müller');
    });

    it('keeps the result but leaves phase finished once the next heat is set', () => {
      const snapshot = heat(h => competitor(h, 1, 'Anna', 'Müller', [[100, 630000]]));
      const model = buildDisplayModel({
        version: 4,
        timing: {heat: heat(h => h.heat = 3), state: State.READY},
        finish: {heat: snapshot, at: '2026-11-29T10:01:00Z'},
        options: {sortKey: 'lane'},
      });
      expect(model.phase).toBe('ready');
      expect(model.result!.heat).toBe(2);
      expect(model.result!.sortKey).toBe('lane');
    });

    it('ranks finished lanes while running with ranking live', () => {
      const model = buildDisplayModel({
        version: 5,
        timing: {heat: heat(h => {
          competitor(h, 1, '', '', [[100, 630000]]);
          competitor(h, 2, '', '', [[50, 290000]]);
          competitor(h, 3, '', '', [[100, 610000]]);
        }), state: State.RUNNING},
        options: {ranking: 'live'},
      });
      expect(model.lanes.slice(0, 3).map(l => l.rank)).toEqual([2, undefined, 1]);
    });

    it('adds the next heat with API names only', () => {
      const model = buildDisplayModel({
        version: 6,
        timing: {heat: heat(), state: State.RUNNING},
        next: {event: API_EVENT, heat: {number: 3, count: 4}, starts: [START_2]},
      });
      expect(model.next!.heat.number).toBe(3);
      expect(model.next!.lanes[1].name).toBe('Ben Schmidt');
      expect(model.next!.lanes[0].empty).toBeTrue();
    });
  });

  describe('points', () => {
    const ALGE = (seconds: number) => Math.round(seconds * 10000);
    const LCM_MEETING = {id: 'M', name: 'M', course: 'LCM' as const, date: '2026-06-01T08:00:00Z'};
    const event: DisplayEvent = {number: 1, distance: 100, styleKey: 'FREESTYLE', genderKey: 'FEMALE', style: 'Freistil',
      isFinal: false, isPrelim: false, fullName: '', source: 'api'};
    const finished = (times: Record<number, number>) => {
      const h: CurrentHeatModel = {event: 1, heat: 1, distance: 100, laps: 2, style: '', runningTime: -1, competitors: new Map()};
      Object.entries(times).forEach(([lane, time]) =>
        h.competitors.set(Number(lane), {splits: new Map([[50, time / 2], [100, time]]), lap: 2, lapM: 100} as never));
      return h;
    };

    it('gives points only for finished lanes without a status', () => {
      const lanes = buildDisplayLanes(finished({1: ALGE(60), 2: ALGE(51.71), 3: ALGE(65)}), [
        {lane: 1, name: 'A'}, {lane: 2, name: 'B'}, {lane: 3, name: 'C', status: 'dq'}, {lane: 4, name: 'D'},
      ], {firstLane: 1, laneCount: 4, nameSource: 'apiOnly', raceDistance: 100, points: pointsContextOf(event, LCM_MEETING)});
      expect(lanes.map(l => l.points)).toEqual([640, 1000, undefined, undefined]);
    });

    it('needs a gender key and a course', () => {
      expect(pointsContextOf({...event, genderKey: undefined}, LCM_MEETING)).toBeUndefined();
      expect(pointsContextOf(event, {...LCM_MEETING, course: undefined})).toBeUndefined();
      expect(pointsContextOf(event, undefined)).toBeUndefined();
      expect(pointsContextOf(event, {...LCM_MEETING, course: 'SCM'})?.table?.name).toBe('SCM 2026');
    });

    it('scores each lane in its own style', () => {
      const time = ALGE(65);
      const starts: DisplayStart[] = [
        {lane: 1, name: 'A'}, {lane: 2, name: 'B', styleKey: 'BACKSTROKE', style: 'Rücken'},
      ];
      const lanes = buildDisplayLanes(finished({1: time, 2: time}), starts,
        {firstLane: 1, laneCount: 2, nameSource: 'apiOnly', raceDistance: 100, points: pointsContextOf(event, LCM_MEETING)});
      expect(lanes[1].points!).toBeGreaterThan(lanes[0].points!);
      expect(lanes[1].style).toBe('Rücken');
      expect(lanes[0].style).toBeUndefined();

      // an event without a style (e.g. a points battle) scores only lanes with their own style
      const noStyle = pointsContextOf({...event, styleKey: undefined}, LCM_MEETING);
      const mixed = buildDisplayLanes(finished({1: time, 2: time}), starts,
        {firstLane: 1, laneCount: 2, nameSource: 'apiOnly', raceDistance: 100, points: noStyle});
      expect(mixed[0].points).toBeUndefined();
      expect(mixed[1].points).toBe(lanes[1].points);
    });
  });
});
