import {Start, StartImpl} from '@swimresults/angular';
import {formatAlgeTime, parseTimeInput} from '../../../../core/function/manual-timing.functions';

// Result.time is in nanoseconds, the time helpers of the manual timing use 1/10000 s
const NANOSECONDS_PER_UNIT = 100_000;

/** "1:02,34" as nanoseconds; null if it isn't a time. Needs the decimals: "10234" would be 10234 seconds. */
export function parseResultTime(input: string): number | null {
    if (!/[.,]\d{1,3}\s*$/.test(input)) return null;
    const units = parseTimeInput(input);
    return units ? units * NANOSECONDS_PER_UNIT : null;
}

/** "1:02,34"; '' without a time. */
export function formatResultTime(nanoseconds: number): string {
    return nanoseconds > 0 ? formatAlgeTime(Math.floor(nanoseconds / NANOSECONDS_PER_UNIT)) : '';
}

/** Anything measured in the water: what a move takes along. */
export function hasMeasuredResult(start: Start): boolean {
    return (start.results ?? []).some(result => result.result_type !== 'registration');
}

export interface MoveTarget {
    id: string;
    heat: number;
    lane: number;
    name: string;
    team: string;
    time: string;
    hasResult: boolean;
    disqualified: boolean;
}

/** The other starts of the event, by heat and lane; starts known only from a result file have neither (0). */
export function moveTargets(starts: Start[], from: Start): MoveTarget[] {
    return starts
        .filter(start => start._id !== from._id)
        .map(start => {
            const impl = new StartImpl(start);
            return {
                id: impl._id,
                heat: impl.heat_number ?? 0,
                lane: impl.lane,
                name: impl.athlete_name,
                team: impl.athlete_team_name,
                time: formatResultTime(impl.getResultMilliseconds()),
                hasResult: hasMeasuredResult(start),
                disqualified: !!impl.disqualification.type
            };
        })
        .sort((a, b) => a.heat - b.heat || a.lane - b.lane || a.name.localeCompare(b.name));
}

/** Translation key (RESULT_EDIT.ERROR.…) for a failed correction. */
export function correctionErrorKey(status: number): string {
    switch (status) {
        case 0: return 'OFFLINE';
        case 401: return 'LOGIN';
        case 403: return 'PERMISSION';
        case 404: return 'NOT_FOUND';
        case 409: return 'CHANGED';
        default: return 'FAILED';
    }
}
