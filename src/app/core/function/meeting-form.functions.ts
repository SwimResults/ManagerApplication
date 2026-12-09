import {Meeting, MEET_ID_PATTERN} from '@swimresults/angular';

/** Meets usually take place on a weekend: a new iteration keeps the weekday (52 weeks later). */
export const ITERATION_SHIFT_DAYS = 364;

/** The same instant 52 weeks later ('' stays ''). */
export function shiftOneYear(iso: string | undefined): string {
    if (!iso) return '';
    const date = new Date(iso);
    if (isNaN(date.getTime())) return '';
    date.setUTCDate(date.getUTCDate() + ITERATION_SHIFT_DAYS);
    return date.toISOString().replace('.000Z', 'Z');
}

/** Two-digit year of an ISO date ('' if missing). */
function shortYear(iso: string | undefined): string {
    const date = iso ? new Date(iso) : undefined;
    return date && !isNaN(date.getTime()) ? String(date.getUTCFullYear() % 100).padStart(2, '0') : '';
}

/**
 * Suggests a meet_id: the previous meeting's meet_id with the new year (PLHM25 → PLHM26), otherwise the series'
 * short name in capitals and digits plus the year (IESC → IESC26). '' if no valid id comes out.
 */
export function suggestMeetId(seriesShortName: string | undefined, previousMeetId: string | undefined, dateStart: string | undefined): string {
    const year = shortYear(dateStart);
    if (!year) return '';
    const fromPrevious = previousMeetId?.match(/^([A-Z0-9]*?[A-Z])\d{2}$/);
    const stem = fromPrevious
        ? fromPrevious[1]
        : (seriesShortName ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const id = stem.slice(0, 10) + year;
    return MEET_ID_PATTERN.test(id) ? id : '';
}

/** Upper-case letters and digits only, as the meet_id rule allows. */
export function normalizeMeetId(value: string): string {
    return (value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

/** Meetings of a series, newest first, without duplicates (lists from several sources). */
export function meetingsOfSeries<T extends Meeting>(meetings: T[], seriesId: string | undefined): T[] {
    if (!seriesId) return [];
    const seen = new Set<string>();
    return meetings
        .filter(m => m.series?._id === seriesId && !seen.has(m._id) && seen.add(m._id))
        .sort((a, b) => (b.date_start ?? '').localeCompare(a.date_start ?? ''));
}

/** Subtitles as one line each in a textarea. */
export function linesToList(text: string): string[] {
    return (text ?? '').split('\n').map(line => line.trim()).filter(line => line.length > 0);
}

/** Next iteration of a series: highest iteration + 1, or null if no meeting of the series is numbered. */
export function suggestIteration(seriesMeetings: Meeting[]): number | null {
    const max = Math.max(0, ...seriesMeetings.map(m => m.iteration ?? 0));
    return max > 0 ? max + 1 : null;
}

/** Iteration for the API: a positive whole number, or 0 for "none" (empty, 0, negative or not a number). */
export function iterationValue(value: number | string | null | undefined): number {
    const n = typeof value === 'string' ? Number(value.trim() || NaN) : value ?? NaN;
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}
