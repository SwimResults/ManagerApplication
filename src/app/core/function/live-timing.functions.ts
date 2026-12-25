import {ConnectionState, State} from '../model/state.model';
import {Competitor, CurrentHeatModel} from '../model/current-heat.model';

/** The log of timing messages keeps only the last ones, else it grows all day. */
export const MAX_LOG_MESSAGES = 500;

export function getClassForState(state: State): string {
    switch (state) {
        case State.NOT_RUNNING:
            return "error"
        case State.READY:
            return "warn"
        case State.RUNNING:
            return "success"
        default:
            return "info";
    }
}

export function getClassForConnectionState(state: ConnectionState | string): string {
    switch (state) {
        case ConnectionState.CONNECTED:
            return "success"
        case "OK":
            return "success"
        case ConnectionState.DISCONNECTED:
            return "error"
        default:
            return "info";
    }
}

export function getAvailableMeters(heat: CurrentHeatModel): number[] {
    if (!heat.competitors || heat.competitors.size <= 0) return [];
    return Array.from(new Set(Array.from(heat.competitors.values()).map(c => {
        return Array.from(c.splits.keys());
    }).reduce((acc, curr) => {
        return acc.concat(curr);
    }))).sort((a, b) => a   - b);
}

export function getCompetitorsSorted(heat: CurrentHeatModel): Competitor[] {
    return Array.from(heat.competitors.values()).sort((a, b) => {
        return a.lane - b.lane;
    });
}

/** A start list entry of the current heat, for the names in the live table. */
export interface LiveTableStart {
    lane: number;
    name: string;
    team?: string;
}

export interface LiveTableRow {
    lane: number;
    name: string;
    team: string;
    lap: number;
    lapM: number;
    splits: Map<number, number>;
}

/**
 * Rows of the live table: every lane with timing data or a start, in lane order. Name and team from the timing
 * system if it sends them (ALGE, manual timing), else from the SwimResults start list (OMEGA sends no names).
 */
export function getLiveTableRows(heat: CurrentHeatModel, starts: LiveTableStart[]): LiveTableRow[] {
    const lanes = new Set<number>([...(heat.competitors?.keys() ?? []), ...starts.map(s => s.lane)]);
    return [...lanes].sort((a, b) => a - b).map(lane => {
        const competitor = heat.competitors?.get(lane);
        const start = starts.find(s => s.lane === lane);
        const timingName = `${competitor?.first_name ?? ''} ${competitor?.last_name ?? ''}`.trim();
        return {
            lane,
            name: timingName || start?.name || '',
            team: (timingName ? competitor?.team?.trim() : '') || start?.team || '',
            lap: competitor?.lap ?? 0,
            lapM: competitor?.lapM ?? 0,
            splits: competitor?.splits ?? new Map<number, number>(),
        };
    });
}
