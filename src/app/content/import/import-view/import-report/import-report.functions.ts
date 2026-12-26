import {ImportPreview, PreviewEvent, PreviewStart} from '../../../../core/service/import-preview.service';

export interface EventSummary {
    event: PreviewEvent;
    newStarts: number;
    changedStarts: number;
    /** The import would change something in this event. */
    changes: boolean;
}

export function summarize(event: PreviewEvent): EventSummary {
    const newStarts = event.starts.filter(s => s.new).length;
    return {
        event,
        newStarts,
        changedStarts: event.starts.length - newStarts,
        changes: event.new || event.starts.length > 0 || event.heats.length > 0 || event.new_heats > 0 || event.new_rankings.length > 0
    };
}

export interface ReportTotals {
    newEvents: number;
    newStarts: number;
    changedStarts: number;
    movedHeats: number;
    otherPersons: number;
}

export function totals(preview: ImportPreview): ReportTotals {
    const events = preview.events.map(summarize);
    const sum = (value: (e: EventSummary) => number) => events.reduce((n, e) => n + value(e), 0);
    return {
        newEvents: sum(e => e.event.new ? 1 : 0),
        newStarts: sum(e => e.newStarts),
        changedStarts: sum(e => e.changedStarts),
        movedHeats: sum(e => e.event.heats.length),
        otherPersons: sum(e => e.event.other_persons)
    };
}

/** Starts for somebody else first, then changed ones, then new ones; each by heat and lane like the server sends them. */
export function sortStarts(starts: PreviewStart[]): PreviewStart[] {
    const order = (s: PreviewStart) => s.other_person ? 0 : s.new ? 2 : 1;
    return [...starts].sort((a, b) => order(a) - order(b));
}

/** Start time of a heat. PDF files only have the clock time, stored without a real date. */
export function heatTimes(before: string, after: string): {old: string, new: string} {
    const days = [before, after].map(t => t ? new Date(t) : null).map(d => d && d.getFullYear() > 1900 ? d.toDateString() : '');
    const withDay = !!days[0] && !!days[1] && days[0] !== days[1];
    return {old: clock(before, withDay), new: clock(after, withDay)};
}

function clock(time: string, withDay: boolean): string {
    if (!time) return '–';
    const date = new Date(time);
    const two = (n: number) => String(n).padStart(2, '0');
    if (date.getFullYear() <= 1900) return `${two(date.getUTCHours())}:${two(date.getUTCMinutes())}`;
    const text = `${two(date.getHours())}:${two(date.getMinutes())}`;
    return withDay ? `${two(date.getDate())}.${two(date.getMonth() + 1)}. ${text}` : text;
}

export function previewErrorKey(status: number): string {
    switch (status) {
        case 404: return 'IMPORT.REPORT.ERROR.NOT_SUPPORTED';
        case 401:
        case 403: return 'IMPORT.REPORT.ERROR.FORBIDDEN';
        case 409: return 'IMPORT.REPORT.ERROR.RUNNING';
        case 400:
        case 422: return 'IMPORT.REPORT.ERROR.FILE';
        default: return 'IMPORT.REPORT.ERROR.OTHER';
    }
}
