import {DisplayLane} from '../model/display-model';
import {sortAndRank} from './display-sort.functions';

function lane(n: number, extra: Partial<DisplayLane> = {}): DisplayLane {
  return {
    lane: n, empty: false, name: `Lane ${n}`, splits: [], currentMeter: 0, lap: 0, finished: false,
    source: {name: 'api'}, ...extra
  };
}
const fin = (n: number, time: number, extra: Partial<DisplayLane> = {}) => lane(n, {finished: true, finalTime: time, ...extra});
const order = (lanes: DisplayLane[]) => lanes.map(l => l.lane);
const ranks = (lanes: DisplayLane[]) => lanes.map(l => l.rank);

describe('sortAndRank', () => {
  it('sorts by final time ascending and ranks', () => {
    const result = sortAndRank([fin(1, 300000), fin(2, 290000), fin(3, 310000)], 'finalTime');
    expect(order(result)).toEqual([2, 1, 3]);
    expect(ranks(result)).toEqual([1, 2, 3]);
  });

  it('gives ties the same rank and skips the next one', () => {
    const result = sortAndRank([fin(1, 300000), fin(2, 290000), fin(3, 290000), fin(4, 310000)], 'finalTime');
    expect(order(result)).toEqual([2, 3, 1, 4]);
    expect(ranks(result)).toEqual([1, 1, 3, 4]);
  });

  it('puts lanes without time, then DQ, then empty lanes last', () => {
    const result = sortAndRank([
      lane(1, {empty: true, name: ''}),
      fin(2, 300000, {status: 'dq'}),
      lane(3, {lastSplit: 150000}),
      fin(4, 320000),
      lane(5, {status: 'dns'}),
      fin(6, 310000),
    ], 'finalTime');
    expect(order(result)).toEqual([6, 4, 3, 5, 2, 1]);
    expect(ranks(result)).toEqual([1, 2, undefined, undefined, undefined, undefined]);
  });

  it('ranks by the absolute difference to the registration time (closest wins)', () => {
    const lanes = [
      fin(1, 300000, {diffToRegistration: -15000}),
      fin(2, 300000, {diffToRegistration: 4000}),
      fin(3, 300000, {diffToRegistration: -4000}),
      fin(4, 300000, {diffToRegistration: 9000}),
      fin(5, 300000),
      lane(6, {lastSplit: 150000}),
    ];
    const closest = sortAndRank(lanes, 'closestToRegistration');
    expect(order(closest)).toEqual([2, 3, 4, 1, 5, 6]);
    expect(ranks(closest)).toEqual([1, 1, 3, 4, undefined, undefined]);

    // the signed key still ranks the biggest improvement first
    expect(order(sortAndRank(lanes, 'diffToRegistration'))).toEqual([1, 3, 2, 4, 5, 6]);
  });

  it('can hide empty lanes', () => {
    const result = sortAndRank([lane(1, {empty: true}), fin(2, 300000)], 'finalTime', {emptyLanes: 'hide'});
    expect(order(result)).toEqual([2]);
  });

  it('sorts by difference to registration time', () => {
    const result = sortAndRank([
      fin(1, 300000, {diffToRegistration: 5000}),
      fin(2, 290000, {diffToRegistration: 20000}),
      fin(3, 310000, {diffToRegistration: -10000}),
      fin(4, 280000),
    ], 'diffToRegistration');
    expect(order(result)).toEqual([3, 1, 2, 4]);
    expect(ranks(result)).toEqual([1, 2, 3, undefined]);
  });

  it('sorts points descending', () => {
    const result = sortAndRank([fin(1, 1, {points: 400}), fin(2, 1, {points: 550}), fin(3, 1)], 'points');
    expect(order(result)).toEqual([2, 1, 3]);
    expect(ranks(result)).toEqual([1, 2, undefined]);
  });

  it('keeps lane order for key lane but ranks by final time', () => {
    const result = sortAndRank([lane(3, {empty: true}), fin(2, 300000), fin(1, 310000), lane(4)], 'lane');
    expect(order(result)).toEqual([1, 2, 4, 3]);
    expect(ranks(result)).toEqual([2, 1, undefined, undefined]);
  });

  it('does not change the input', () => {
    const input = [fin(1, 300000), fin(2, 290000)];
    sortAndRank(input, 'finalTime');
    expect(order(input)).toEqual([1, 2]);
    expect(input[0].rank).toBeUndefined();
  });
});
