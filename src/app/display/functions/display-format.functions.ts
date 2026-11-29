import {ALGE_UNITS_PER_SECOND} from '../../core/function/manual-timing.functions';

import {NAME_FORMATS} from '../model/display-profile';

export type NameFormat = typeof NAME_FORMATS[number];

export interface NameParts {
  name: string;
  firstName?: string;
  lastName?: string;
}

/** API result times are nanoseconds; one ALGE unit is 1/10000 s = 100 000 ns. */
export function nanosecondsToAlge(ns: number | null | undefined): number | undefined {
  if (!ns || ns <= 0) return undefined;
  return Math.round(ns / 100_000);
}

/**
 * Splits "Vorname Nachname" at the last space (the API only has the full name).
 * Multi-part last names ("van der Berg") end up partly in the first name; acceptable for display.
 */
export function splitFullName(full: string): {firstName?: string; lastName?: string} {
  const text = full.trim().replace(/\s+/g, ' ');
  if (!text) return {};
  const index = text.lastIndexOf(' ');
  if (index < 0) return {lastName: text};
  return {firstName: text.slice(0, index), lastName: text.slice(index + 1)};
}

export function formatDisplayName(parts: NameParts, format: NameFormat): string {
  const first = parts.firstName?.trim() ?? '';
  const last = parts.lastName?.trim() ?? '';
  if (!first && !last) return parts.name;

  switch (format) {
    case 'first last':
      return [first, last].filter(p => p).join(' ');
    case 'last, first':
      return first && last ? `${last}, ${first}` : last || first;
    case 'LAST first':
      return [last.toLocaleUpperCase(), first].filter(p => p).join(' ');
    case 'f. last':
      return first && last ? `${first.charAt(0)}. ${last}` : last || first;
    case 'last':
      return last || first;
    case 'first':
      return first || last;
  }
}

export interface TimeFormatOptions {
  decimal?: ',' | '.';
  /** Prefix positive values with "+" (differences). */
  sign?: boolean;
  /** 'auto': "ss,hh" below one minute, else "m:ss,hh"; 'minutes': always "m:ss,hh"; 'seconds': "sss,hh". */
  mode?: 'auto' | 'minutes' | 'seconds';
  precision?: 'hundredths' | 'tenths';
}

/** Formats ALGE units (truncated, never rounded up). Negative values keep a "-". Undefined/NaN give "". */
export function formatDisplayTime(units: number | null | undefined, options: TimeFormatOptions = {}): string {
  if (units === null || units === undefined || isNaN(units)) return '';
  const decimal = options.decimal ?? ',';
  const mode = options.mode ?? 'auto';
  const negative = units < 0;
  const abs = Math.abs(units);

  const hundredths = Math.floor(abs / 100) % 100;
  const fraction = options.precision === 'tenths' ? `${Math.floor(hundredths / 10)}` : hundredths.toString().padStart(2, '0');
  const totalSeconds = Math.floor(abs / ALGE_UNITS_PER_SECOND);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  let body: string;
  if (mode === 'seconds') body = `${totalSeconds}${decimal}${fraction}`;
  else if (minutes > 0 || mode === 'minutes') body = `${minutes}:${seconds.toString().padStart(2, '0')}${decimal}${fraction}`;
  else body = `${seconds}${decimal}${fraction}`;

  if (negative) return `-${body}`;
  return options.sign ? `+${body}` : body;
}

/** a − b, or undefined if one is missing. */
export function timeDiff(a: number | undefined, b: number | undefined): number | undefined {
  if (a === undefined || b === undefined || a < 0 || b <= 0) return undefined;
  return a - b;
}
