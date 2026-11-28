// Time helpers for manual live timing.
// Times use the ALGE unit the import-service expects: 1/10000 s (last four digits are the fraction),
// e.g. 1:02,34 = 62.34 s = 623400.

export const ALGE_UNITS_PER_SECOND = 10000;

// The import-service parses the last four digits as the fraction and fails on shorter values,
// so anything below one second is rejected before sending.
export const MIN_SENDABLE_TIME = ALGE_UNITS_PER_SECOND;

export function millisecondsToAlgeTime(ms: number): number {
    return Math.max(0, Math.round(ms * 10));
}

/**
 * Parses "62.34", "62,34", "1:02,34", "1:02.345" or "1:01:02,3" into ALGE units.
 * Returns null for anything else (also for minutes/seconds >= 60 after a colon).
 */
export function parseTimeInput(input: string | null | undefined): number | null {
    if (input === null || input === undefined) return null;
    const text = input.trim();
    if (!text) return null;

    const match = /^(?:(\d+):)?(?:(\d+):)?(\d+)(?:[.,](\d{1,4}))?$/.exec(text);
    if (!match) return null;

    // With one colon the first group holds the minutes, with two it holds the hours.
    const hasHours = match[2] !== undefined;
    const hours = hasHours ? Number(match[1]) : 0;
    const minutes = hasHours ? Number(match[2]) : Number(match[1] ?? 0);
    const seconds = Number(match[3]);
    const fraction = Number((match[4] ?? '').padEnd(4, '0'));

    if (match[1] !== undefined && seconds >= 60) return null;
    if (hasHours && minutes >= 60) return null;

    return ((hours * 60 + minutes) * 60 + seconds) * ALGE_UNITS_PER_SECOND + fraction;
}

/** Formats ALGE units as "m:ss,hh" (or "h:mm:ss,hh"); negative values give "--:--,--". */
export function formatAlgeTime(units: number | null | undefined): string {
    if (units === null || units === undefined || units < 0 || isNaN(units)) return '--:--,--';

    const hundredths = Math.floor(units / 100) % 100;
    const totalSeconds = Math.floor(units / ALGE_UNITS_PER_SECOND);
    const seconds = totalSeconds % 60;
    const totalMinutes = Math.floor(totalSeconds / 60);
    const minutes = totalMinutes % 60;
    const hours = Math.floor(totalMinutes / 60);

    const pad = (n: number) => n.toString().padStart(2, '0');
    const head = hours > 0 ? `${hours}:${pad(minutes)}` : `${minutes}`;
    return `${head}:${pad(seconds)},${pad(hundredths)}`;
}

/** Next split distance after `currentMeters`, capped at the race distance. */
export function nextSplitMeters(currentMeters: number, splitLength: number, distance: number): number {
    const step = splitLength > 0 ? splitLength : 50;
    const next = Math.floor(Math.max(0, currentMeters) / step) * step + step;
    return distance > 0 ? Math.min(next, distance) : next;
}
