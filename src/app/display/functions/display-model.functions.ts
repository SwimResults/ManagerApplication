import {MeetingEvent, MeetingImpl, ResultTypes, Start, StartImpl} from '@swimresults/angular';
import {CurrentHeatModel} from '../../core/model/current-heat.model';
import {State} from '../../core/model/state.model';
import {
  DisplayEvent, DisplayHeatInfo, DisplayLane, DisplayMeeting, DisplayMeetingStatus, DisplayModel, DisplayNextHeat, DisplayPhase,
  DisplayTimeline,
  DisplayResult, LaneStatus, NameSource, SortKey
} from '../model/display-model';
import {nanosecondsToAlge, splitFullName, timeDiff} from './display-format.functions';
import {sortAndRank} from './display-sort.functions';
import {baseTimeTableFor, PointsContext, pointsFor, withStyle} from '../../core/points/points.functions';

export const DEFAULT_FIRST_LANE = 1;
export const DEFAULT_LANE_COUNT = 8;

/** Translates `key`; returns `fallback` if there is no translation. */
export type Translator = (key: string, fallback: string) => string;

/** One API start, reduced to what the display needs. */
export interface DisplayStart {
  lane: number;
  name: string;
  year?: number;
  team?: string;
  registrationTime?: number;
  points?: number;
  status?: LaneStatus;
  isRelay?: boolean;
  /** The start's own style key (BACKSTROKE, …), if it doesn't swim the event's style. */
  styleKey?: string;
  /** Translated name of styleKey. */
  style?: string;
}

/** API data for one heat. */
export interface DisplayApiHeat {
  event?: DisplayEvent;
  heatCount?: number;
  plannedStart?: string;
  starts: DisplayStart[];
}

export interface DisplayBuildOptions {
  nameSource: NameSource;
  sortKey: SortKey;
  /** 'live' also ranks lanes that finished while the heat is running. */
  ranking: 'onFinish' | 'live';
}

export const DEFAULT_BUILD_OPTIONS: DisplayBuildOptions = {nameSource: 'timingFirst', sortKey: 'finalTime', ranking: 'onFinish'};

export interface DisplayModelInput {
  version: number;
  timing: {heat: CurrentHeatModel; state: State};
  meeting?: DisplayMeeting;
  firstLane?: number;
  laneCount?: number;
  /** API data for the timing state's current event/heat. */
  current?: DisplayApiHeat;
  /**
   * Last finish snapshot (timing) with the API data of its heat, and the timing names that were left over from the
   * heat before it (ignored, as in the live lanes).
   */
  finish?: {heat: CurrentHeatModel; at: string; api?: DisplayApiHeat; staleTimingNames?: Record<number, string>};
  next?: {event: DisplayEvent; heat: DisplayHeatInfo; starts: DisplayStart[]};
  timeline?: DisplayTimeline;
  meetingStatus?: DisplayMeetingStatus;
  /** Timing names per lane that belong to the previous heat; ignored while unchanged. */
  staleTimingNames?: Record<number, string>;
  options?: Partial<DisplayBuildOptions>;
}

// --- API conversion -------------------------------------------------------------------------------

export function toDisplayMeeting(meeting: MeetingImpl | undefined): DisplayMeeting | undefined {
  if (!meeting?.meet_id) return undefined;
  const name = typeof meeting.getFullSeriesNameWithYear === 'function'
    ? meeting.getFullSeriesNameWithYear()
    : (meeting.series?.name_full ?? meeting.meet_id);
  const colors = meeting.layout?.color_set;
  return {
    id: meeting.meet_id,
    name,
    logoUrl: meeting.layout?.logo_url || undefined,
    colors: colors?.primary || colors?.secondary ? {primary: colors.primary, secondary: colors.secondary} : undefined,
    liveUrl: meeting.data?.livetiming_url || undefined,
    date: meeting.date_start || undefined,
    course: meeting.course || undefined,
  };
}

export function toDisplayEvent(event: MeetingEvent, t: Translator): DisplayEvent {
  const styleName = event.style?.name ?? '';
  const style = styleName ? t(`COMMON.STYLE.${styleName}.NAME`, styleName) : '';
  const gender = event.gender ? t(`COMMON.GENDER.${event.gender}.NAME`, event.gender) : undefined;
  const isFinal = !!event.final?.is_final;
  const isPrelim = !!event.final?.is_prelim;
  const finalName = event.final?.name || undefined;
  const round = finalName ?? (isFinal ? t('DISPLAY.EVENT.FINAL', 'Finale') : isPrelim ? t('DISPLAY.EVENT.PRELIM', 'Vorlauf') : '');
  const distanceText = event.relay_distance || (event.distance ? `${event.distance}m` : '');

  return {
    number: event.number ?? 0,
    distance: event.distance ?? 0,
    relayDistance: event.relay_distance || undefined,
    style,
    styleKey: styleName || undefined,
    gender,
    genderKey: event.gender || undefined,
    extension: event.name_extension || undefined,
    isFinal,
    isPrelim,
    finalName,
    fullName: [distanceText, style, event.name_extension, gender, round].filter(p => p).join(' '),
    source: 'api',
  };
}

/** Event from the timing system only (no API data). */
export function timingDisplayEvent(heat: CurrentHeatModel): DisplayEvent | undefined {
  if (!heat.event) return undefined;
  const style = heat.style?.trim() ?? '';
  const distanceText = heat.distance > 0 && !style.includes(String(heat.distance)) ? `${heat.distance}m` : '';
  return {
    number: heat.event,
    distance: heat.distance ?? 0,
    style,
    isFinal: false,
    isPrelim: false,
    fullName: [distanceText, style].filter(p => p).join(' '),
    source: 'timing',
  };
}

function statusFromDisqualification(type: string | undefined, reason: string | undefined): LaneStatus | undefined {
  const value = (type ?? '').trim().toUpperCase();
  if (value === 'DNS') return 'dns';
  if (value === 'DNF') return 'dnf';
  if (value || (reason ?? '').trim()) return 'dq';
  return undefined;
}

/** Short style name for the display ("Rücken", "Schmetterling"), else the full name, else the key. */
export function styleName(styleKey: string, t?: Translator): string {
  if (!t) return styleKey;
  return t(`DISPLAY.STYLE.${styleKey}`, t(`COMMON.STYLE.${styleKey}.NAME`, styleKey));
}

export function toDisplayStart(raw: Start, t?: Translator): DisplayStart | undefined {
  if (!raw.lane || raw.lane <= 0 || raw.emptyLane) return undefined;
  const start = raw instanceof StartImpl ? raw : new StartImpl(raw);
  return {
    lane: start.lane,
    name: (start.athlete_name ?? '').trim(),
    year: start.athlete_year > 0 ? start.athlete_year : undefined,
    team: start.athlete_team_name?.trim() || undefined,
    registrationTime: nanosecondsToAlge(start.getTimeMilliseconds(ResultTypes.REGISTRATION)),
    points: start.points || undefined,
    status: statusFromDisqualification(start.disqualification?.type, start.disqualification?.reason),
    isRelay: !!start.is_relay,
    styleKey: start.style || undefined,
    style: start.style ? styleName(start.style, t) : undefined,
  };
}

/** Planned start of a heat from its starts (API estimation, delay first). */
export function plannedStartOf(starts: Start[]): string | undefined {
  for (const start of starts) {
    const time = start.heat?.start_delay_estimation || start.heat?.start_estimation;
    if (time && new Date(time).getFullYear() > 2000) return time;
  }
  return undefined;
}

// --- next heat ------------------------------------------------------------------------------------

/** Next heat number within the event, or null if the current one is the last (or the count is unknown). */
export function nextHeatInEvent(heat: number, heatCount: number | undefined): number | null {
  if (!heatCount || heat <= 0) return null;
  return heat < heatCount ? heat + 1 : null;
}

/** Event numbers after `event`, ascending. */
export function eventsAfter(event: number, eventNumbers: number[]): number[] {
  return [...new Set(eventNumbers)].filter(n => n > event).sort((a, b) => a - b);
}

// --- lanes ----------------------------------------------------------------------------------------

function pick<T>(source: NameSource, timing: T | undefined, api: T | undefined): {value?: T; from: 'api' | 'timing' | 'none'} {
  const has = (v: T | undefined) => v !== undefined && v !== null && v !== '' as unknown as T;
  const timingAllowed = source !== 'apiOnly';
  const apiAllowed = source !== 'timingOnly';
  const order: ('timing' | 'api')[] = source === 'apiFirst' || source === 'apiOnly' ? ['api', 'timing'] : ['timing', 'api'];
  for (const from of order) {
    if (from === 'timing' && timingAllowed && has(timing)) return {value: timing, from};
    if (from === 'api' && apiAllowed && has(api)) return {value: api, from};
  }
  return {from: 'none'};
}

function toYear(value: number | string | undefined): number | undefined {
  const year = Number(value);
  return Number.isFinite(year) && year > 0 ? year : undefined;
}

export interface LaneBuildOptions {
  firstLane: number;
  laneCount: number;
  nameSource: NameSource;
  /** Race distance in metres; a lane with a split at or beyond it is finished. 0 = unknown. */
  raceDistance: number;
  staleTimingNames?: Record<number, string>;
  /** Event and base time table for points; no points without. */
  points?: PointsContext;
}

/**
 * Points context of an event in a meeting: needs the meeting's course and an API event (timing events have no
 * gender key). Without a style key only starts with their own style get points.
 */
export function pointsContextOf(event: DisplayEvent | undefined, meeting: DisplayMeeting | undefined): PointsContext | undefined {
  if (!event?.genderKey || !meeting?.course) return undefined;
  return {event, table: baseTimeTableFor(meeting.course, meeting.date)};
}

/** Pool lanes merged from timing (wins by default) and API data, in lane order. */
export function buildDisplayLanes(timing: CurrentHeatModel | undefined, starts: DisplayStart[], options: LaneBuildOptions): DisplayLane[] {
  const laneNumbers = new Set<number>();
  for (let i = 0; i < options.laneCount; i++) laneNumbers.add(options.firstLane + i);
  starts.forEach(s => laneNumbers.add(s.lane));
  timing?.competitors.forEach((_c, lane) => { if (lane > 0) laneNumbers.add(lane); });

  const lanes = [...laneNumbers].sort((a, b) => a - b).map(laneNumber => {
    const competitor = timing?.competitors.get(laneNumber);
    const start = starts.find(s => s.lane === laneNumber);

    let timingName = competitor ? `${competitor.first_name ?? ''} ${competitor.last_name ?? ''}`.trim() : '';
    const stale = !!timingName && options.staleTimingNames?.[laneNumber] === timingName;
    if (stale) timingName = '';

    const name = pick(options.nameSource, timingName, start?.name);
    const team = pick(options.nameSource, stale ? undefined : competitor?.team?.trim(), start?.team);
    const year = pick(options.nameSource, stale ? undefined : toYear(competitor?.year), start?.year);

    let parts: {firstName?: string; lastName?: string} = {};
    if (name.from === 'timing' && competitor?.first_name?.trim() && competitor?.last_name?.trim()) {
      parts = {firstName: competitor.first_name.trim(), lastName: competitor.last_name.trim()};
    } else if (name.value && !(name.from === 'api' && start?.isRelay)) {
      parts = splitFullName(name.value);
    }

    const splits = competitor
      ? [...competitor.splits.entries()].filter(([, time]) => time >= 0).map(([meter, time]) => ({meter, time}))
        .sort((a, b) => a.meter - b.meter)
      : [];
    const last = splits[splits.length - 1];
    const finishSplit = options.raceDistance > 0 ? splits.find(s => s.meter >= options.raceDistance) : undefined;
    const finalTime = finishSplit?.time;

    const lane: DisplayLane = {
      lane: laneNumber,
      empty: !name.value && splits.length === 0 && !start,
      name: name.value ?? '',
      ...parts,
      year: year.value,
      team: team.value,
      registrationTime: start?.registrationTime,
      splits,
      currentMeter: Math.max(last?.meter ?? 0, competitor?.lapM ?? 0),
      lap: competitor?.lap ?? 0,
      lastSplit: last?.time,
      finalTime,
      finished: finalTime !== undefined,
      diffToRegistration: start?.status ? undefined : timeDiff(finalTime, start?.registrationTime),
      points: start?.points || (start?.status ? undefined : pointsFor(finalTime, withStyle(options.points, start?.styleKey))),
      status: start?.status,
      styleKey: start?.styleKey,
      style: start?.style,
      source: {name: name.from},
    };
    return lane;
  });

  // DQ/DNS/DNF lanes have no difference and are not the leader
  const leader = Math.min(...lanes.filter(l => l.finished && !l.status).map(l => l.finalTime!));
  if (Number.isFinite(leader)) {
    lanes.forEach(l => { if (l.finished && !l.status) l.diffToLeader = l.finalTime! - leader; });
  }
  return lanes;
}

function maxSplitMeter(heat: CurrentHeatModel): number {
  let max = 0;
  heat.competitors.forEach(c => c.splits.forEach((time, meter) => { if (time >= 0 && meter > max) max = meter; }));
  return max;
}

/** Timing distance, else API distance. With `fallbackToSplits` (finish snapshot) the furthest split. */
export function raceDistanceOf(heat: CurrentHeatModel, event: DisplayEvent | undefined, fallbackToSplits: boolean): number {
  if (heat.distance > 0) return heat.distance;
  if (event && event.distance > 0) return event.distance;
  return fallbackToSplits ? maxSplitMeter(heat) : 0;
}

// --- model ----------------------------------------------------------------------------------------

export function buildDisplayModel(input: DisplayModelInput): DisplayModel {
  const options = {...DEFAULT_BUILD_OPTIONS, ...input.options};
  const heat = input.timing.heat;
  // ?? not ||: pools with lanes 0–9 have firstLane 0
  const firstLane = input.firstLane ?? DEFAULT_FIRST_LANE;
  const laneCount = input.laneCount || DEFAULT_LANE_COUNT;
  const event = input.current?.event ?? timingDisplayEvent(heat);

  let lanes = buildDisplayLanes(heat, input.current?.starts ?? [], {
    firstLane, laneCount, nameSource: options.nameSource,
    raceDistance: raceDistanceOf(heat, event, false),
    staleTimingNames: input.staleTimingNames,
    points: pointsContextOf(event, input.meeting),
  });
  if (options.ranking === 'live') {
    const ranks = new Map(sortAndRank(lanes, 'finalTime').map(l => [l.lane, l.rank]));
    lanes = lanes.map(l => ({...l, rank: ranks.get(l.lane)}));
  }

  let result: DisplayResult | undefined;
  if (input.finish) {
    const snapshot = input.finish.heat;
    const snapshotEvent = input.finish.api?.event ?? timingDisplayEvent(snapshot);
    const resultLanes = buildDisplayLanes(snapshot, input.finish.api?.starts ?? [], {
      firstLane, laneCount, nameSource: options.nameSource,
      raceDistance: raceDistanceOf(snapshot, snapshotEvent, true),
      staleTimingNames: input.finish.staleTimingNames,
      points: pointsContextOf(snapshotEvent, input.meeting),
    });
    result = {
      event: snapshot.event,
      heat: snapshot.heat,
      eventInfo: snapshotEvent,
      heatCount: input.finish.api?.heatCount,
      finishedAt: input.finish.at,
      sortKey: options.sortKey,
      lanes: sortAndRank(resultLanes, options.sortKey),
    };
  }

  let next: DisplayNextHeat | undefined;
  if (input.next) {
    next = {
      event: input.next.event,
      heat: input.next.heat,
      lanes: buildDisplayLanes(undefined, input.next.starts, {firstLane, laneCount, nameSource: 'apiOnly', raceDistance: 0}),
    };
  }

  const resultIsCurrent = !!result && result.event === heat.event && result.heat === heat.heat;
  let phase: DisplayPhase;
  if (input.timing.state === State.RUNNING) phase = 'running';
  else if (resultIsCurrent) phase = 'finished';
  else if (heat.event > 0 || heat.heat > 0) phase = 'ready';
  else phase = 'idle';

  return {
    version: input.version,
    meeting: input.meeting,
    event,
    heat: {number: heat.heat, count: input.current?.heatCount, plannedStart: input.current?.plannedStart},
    phase,
    runningTime: heat.runningTime ?? -1,
    lanes,
    laneCount,
    firstLane,
    result,
    next,
    meetingStatus: input.meetingStatus,
    timeline: {...input.timeline},
  };
}
