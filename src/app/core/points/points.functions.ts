// World Aquatics (formerly FINA) points: P = 1000 · (B / T)³, truncated to an integer
// (B = base time, T = swim time). See worldaquatics.com/swimming/points and points-base-times.ts.
// Used by the live display and the start list rules. Times are ALGE units (1/10000 s).

import {BASE_TIME_TABLES, BaseTimeTable, PointsCourse, PointsGender} from './points-base-times';

/** Event fields the points need (the API's style and gender keys, not the translated names). */
export interface PointsEvent {
  distance: number;
  relayDistance?: string;
  /** API style key (FREESTYLE, …); for a start with its own style, that style. */
  styleKey?: string;
  /** API gender key (MALE, FEMALE, MIXED). */
  genderKey?: string;
}

const RELAY_DISTANCE = /^\s*(\d+)\s*[x×*]\s*(\d+)/i;

/** Key in the base time table ("100 FREESTYLE", "4x50 MEDLEY"), or undefined if the event can't have points. */
export function pointsEventKey(event: PointsEvent): string | undefined {
  const style = event.styleKey?.trim().toUpperCase();
  if (!style) return undefined;
  const relay = event.relayDistance ? RELAY_DISTANCE.exec(event.relayDistance) : null;
  if (relay) return `${Number(relay[1])}x${Number(relay[2])} ${style}`;
  return event.distance > 0 ? `${event.distance} ${style}` : undefined;
}

function isoDate(date: string | Date | undefined): string {
  const value = date ? new Date(date) : new Date();
  const valid = Number.isNaN(value.getTime()) ? new Date() : value;
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${valid.getFullYear()}-${pad(valid.getMonth() + 1)}-${pad(valid.getDate())}`;
}

/**
 * Base time table of the course for a date (e.g. the meeting's start): the one valid on that date, else the newest
 * one that started before it, else the oldest one.
 */
export function baseTimeTableFor(course: PointsCourse, date?: string | Date,
                                 tables: readonly BaseTimeTable[] = BASE_TIME_TABLES): BaseTimeTable | undefined {
  const day = isoDate(date);
  const ofCourse = tables.filter(t => t.course === course).sort((a, b) => a.validFrom.localeCompare(b.validFrom));
  return ofCourse.find(t => t.validFrom <= day && day <= t.validTo)
    ?? [...ofCourse].reverse().find(t => t.validFrom <= day)
    ?? ofCourse[0];
}

/** Base time in ALGE units (1/10000 s), or undefined if the table has none for this event and gender. */
export function baseTimeOf(event: PointsEvent, table: BaseTimeTable | undefined): number | undefined {
  const key = pointsEventKey(event);
  const gender = event.genderKey?.trim().toUpperCase() as PointsGender | undefined;
  if (!key || !table || !gender || !(gender in table.times)) return undefined;
  const seconds = table.times[gender][key];
  return seconds ? Math.round(seconds * 100) * 100 : undefined;
}

/** Points for a time (ALGE units); both times count in hundredths, the swim time truncated like a result. */
export function worldAquaticsPoints(time: number, baseTime: number): number | undefined {
  const t = BigInt(Math.floor(time / 100));
  const b = BigInt(Math.round(baseTime / 100));
  if (t <= 0n || b <= 0n) return undefined;
  // integer arithmetic: floor(1000 · b³ / t³) without floating point rounding at whole points
  return Number(1000n * b * b * b / (t * t * t));
}

export interface PointsContext {
  event: PointsEvent;
  table: BaseTimeTable | undefined;
}

/** The context with a start's own style (empty = unchanged). */
export function withStyle(context: PointsContext | undefined, styleKey: string | undefined): PointsContext | undefined {
  if (!context || !styleKey) return context;
  return {...context, event: {...context.event, styleKey}};
}

/** Points of a final time in an event, or undefined if there is no base time. */
export function pointsFor(time: number | undefined, context: PointsContext | undefined): number | undefined {
  if (time === undefined || !context) return undefined;
  const base = baseTimeOf(context.event, context.table);
  return base === undefined ? undefined : worldAquaticsPoints(time, base);
}
