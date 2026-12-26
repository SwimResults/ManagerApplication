import {ImportPreview, PreviewEvent, PreviewStart} from '../../../../core/service/import-preview.service';

// Example data for the tests

export function previewStart(name: string, values: Partial<PreviewStart> = {}): PreviewStart {
    return {heat: 1, lane: 1, name, year: 2010, team: 'SV', new: false, other_person: false, changes: [], ...values};
}

export function previewEvent(number: number, values: Partial<PreviewEvent> = {}): PreviewEvent {
    return {number, new: false, new_rankings: [], new_heats: 0, heats: [], starts: [], unchanged: 0, not_in_file: [], other_persons: 0, ...values};
}

export function importPreview(events: PreviewEvent[], values: Partial<ImportPreview> = {}): ImportPreview {
    return {events, new_teams: [], new_athletes: [], failed: 0, problems: [], unreadable: 0, unreadable_rows: [], ...values};
}
