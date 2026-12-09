import {DisplayLane, SortKey} from '../model/display-model';

export interface SortOptions {
  /** 'last' (default) keeps empty lanes at the end, 'hide' removes them. */
  emptyLanes?: 'last' | 'hide';
}

/** The value a lane is sorted by; undefined = no value (no time, not finished, DQ handled separately). */
export function sortValue(lane: DisplayLane, key: SortKey): number | undefined {
  switch (key) {
    case 'finalTime':
      return lane.finished ? lane.finalTime : undefined;
    case 'diffToRegistration':
      return lane.finished ? lane.diffToRegistration : undefined;
    case 'closestToRegistration':
      return lane.finished && lane.diffToRegistration !== undefined ? Math.abs(lane.diffToRegistration) : undefined;
    case 'points':
      return lane.points !== undefined && lane.points > 0 ? lane.points : undefined;
    case 'lane':
      return lane.lane;
  }
}

/** 0 = has a value, 1 = no value (DNF/DNS/no time), 2 = DQ, 3 = empty lane. */
function group(lane: DisplayLane, value: number | undefined): number {
  if (lane.empty) return 3;
  if (lane.status === 'dq') return 2;
  if (value === undefined || lane.status === 'dns' || lane.status === 'dnf') return 1;
  return 0;
}

/**
 * Sorts lanes for a result list and sets `rank`.
 * Order: lanes with a value (ascending; points descending), then lanes without value, then DQ, then empty lanes.
 * Within the last three groups: lane order. Equal values share a rank (1, 1, 3). Only lanes with a value get a
 * rank. With key 'lane', lanes stay in lane order and are ranked by final time.
 * Returns new lane objects; the input is not changed.
 */
export function sortAndRank(lanes: DisplayLane[], key: SortKey, options: SortOptions = {}): DisplayLane[] {
  const rankKey: SortKey = key === 'lane' ? 'finalTime' : key;
  const descending = rankKey === 'points';

  const entries = lanes
    .filter(lane => !(options.emptyLanes === 'hide' && lane.empty))
    .map(lane => {
      const value = sortValue(lane, key);
      const rankValue = sortValue(lane, rankKey);
      return {
        lane: {...lane, rank: undefined} as DisplayLane,
        value, rankValue,
        group: group(lane, value),
        rankGroup: group(lane, rankValue),
      };
    });

  const compareValues = (a?: number, b?: number) => descending ? b! - a! : a! - b!;

  entries.sort((a, b) => {
    if (key === 'lane') {
      if ((a.lane.empty ? 1 : 0) !== (b.lane.empty ? 1 : 0)) return a.lane.empty ? 1 : -1;
      return a.lane.lane - b.lane.lane;
    }
    if (a.group !== b.group) return a.group - b.group;
    if (a.group === 0 && a.value !== b.value) return compareValues(a.value, b.value);
    return a.lane.lane - b.lane.lane;
  });

  // Ranks from the rank value, independent of the display order.
  const ranked = entries.filter(e => e.rankGroup === 0)
    .sort((a, b) => compareValues(a.rankValue, b.rankValue));
  ranked.forEach((entry, index) => {
    const previous = ranked[index - 1];
    entry.lane.rank = previous && previous.rankValue === entry.rankValue ? previous.lane.rank : index + 1;
  });

  return entries.map(e => e.lane);
}
