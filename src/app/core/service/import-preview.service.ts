import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Observable} from 'rxjs';
import {ImportFileRequest, injectApiUrl} from '@swimresults/angular';

/** What an import would change; nothing is written. Same as ImportPreview in import-service. */
export interface ImportPreview {
    /** The events of the file, by number. */
    events: PreviewEvent[];
    /** Clubs and swimmers that take part in the meeting for the first time. */
    new_teams: string[];
    new_athletes: string[];
    /** Rows that would not be imported, and the first of them. */
    failed: number;
    problems: string[];
    /** Rows of a PDF that could not be read, and the first of them. */
    unreadable: number;
    unreadable_rows: string[];
}

export interface PreviewEvent {
    number: number;
    new: boolean;
    new_rankings: string[];
    new_heats: number;
    /** Heats with another start time. */
    heats: {number: number, old: string, new: string}[];
    /** New and changed starts. */
    starts: PreviewStart[];
    unchanged: number;
    /** Starts of the meeting that aren't in the file; an import never removes them. */
    not_in_file: PreviewStart[];
    /** Changed starts that would belong to somebody else. */
    other_persons: number;
}

/** The start as it is now, or as it would be if it's new. */
export interface PreviewStart {
    heat: number;
    lane: number;
    name: string;
    year: number;
    team: string;
    new: boolean;
    other_person: boolean;
    changes: PreviewChange[];
}

export interface PreviewChange {
    field: string;
    detail?: string;
    old: string;
    new: string;
}

/**
 * Checks an import file without importing it.
 * Belongs in ImportFileService of @swimresults/angular; move it there with the library's next release.
 */
@Injectable({
    providedIn: 'root'
})
export class ImportPreviewService {
    private http = inject(HttpClient);
    private url = injectApiUrl('import_service');

    preview(request: ImportFileRequest, file: File | null): Observable<ImportPreview> {
        return this.http.post<ImportPreview>(this.url + 'file/preview', file ? this.form(request, file) : request);
    }

    private form(request: ImportFileRequest, file: File): FormData {
        const form = new FormData();
        form.append('file', file);
        form.append('file_extension', request.file_extension);
        form.append('file_type', request.file_type);
        form.append('meeting', request.meeting);
        request.exclude_events.forEach(event => form.append('exclude_events', String(event)));
        request.include_events.forEach(event => form.append('include_events', String(event)));
        (request.features ?? []).forEach(feature => form.append('features', feature));
        if (request.text) form.append('text', request.text);
        return form;
    }
}
