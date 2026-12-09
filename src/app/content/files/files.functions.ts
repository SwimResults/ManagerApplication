import {FILE_UPLOAD_EXTENSIONS, FILE_UPLOAD_MAX_SIZE, StorageFile, StorageFileInput} from '@swimresults/angular';

/** Where the DownloadPage serves a file's `path` from (same base as the apps). */
export const DOWNLOAD_BASE_URL = 'https://download.swimresults.de';

/**
 * File names the apps translate (`FILES.FILE_NAMES.<key>` in Web, iOS and Android). Any other name is a custom name:
 * the WebApplication shows it as written.
 */
export const KNOWN_FILE_NAMES: readonly string[] = [
    'MEETING_INFO', 'REGISTRATION_LIST', 'START_LIST', 'RESULTS_LIST', 'QUALIFICATION_LIST',
    'DSV_DEFINITION', 'DSV_RESULTS', 'LENEX_DEFINITION', 'LENEX_RESULTS',
    'REGISTRATION_SOFTWARE', 'DATA_PROTECTION', 'PRIVACY_INFORMATION', 'OVERNIGHT_STAY_TICKETS',
];

/** Where a file comes from: uploaded here, a path on the download server (SFTP, imports) or an external link. */
export type FileSource = 'upload' | 'path' | 'url';

/** The editor's state for one file. */
export interface FileDraft {
    /** id of the record being edited; absent for a new one */
    id?: string;
    /** a key of KNOWN_FILE_NAMES, or '' for a custom name */
    nameKey: string;
    customName: string;
    source: FileSource;
    path: string;
    url: string;
    extension: string;
    inFileList: boolean;
    hidden: boolean;
    existing: boolean;
    ordering: number;
    /** a file chosen for upload (source 'upload') */
    upload?: File | null;
}

export function isKnownFileName(name: string | undefined): boolean {
    return !!name && KNOWN_FILE_NAMES.includes(name);
}

/** The link the apps open for a file: its url, else its path on the download server; '' if it has neither. */
export function fileLink(file: Pick<StorageFile, 'url' | 'path'>): string {
    if (file.url) return file.url;
    if (file.path) return DOWNLOAD_BASE_URL + file.path;
    return '';
}

/** True if the file's path points into the record's own upload directory on the server. */
export function isUploaded(file: Pick<StorageFile, '_id' | 'meeting' | 'path'>): boolean {
    return !!file.path && file.path.startsWith(`/uploads/${file.meeting}/${file._id}/`);
}

export function sourceOf(file: StorageFile): FileSource {
    if (file.url) return 'url';
    if (file.path && !isUploaded(file)) return 'path';
    return 'upload';
}

/** Lower-case extension of a file name, path or URL ('' if none). */
export function extensionOf(name: string): string {
    const clean = name.split(/[?#]/)[0];
    const base = clean.slice(clean.lastIndexOf('/') + 1);
    const dot = base.lastIndexOf('.');
    return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/** `ordering` for a new file: after all others, in steps of 10 so files can be moved between two. */
export function nextOrdering(files: StorageFile[]): number {
    return files.reduce((max, f) => Math.max(max, f.ordering ?? 0), 0) + 10;
}

/** Files in the order the apps show them (by `ordering`, stable). */
export function sortFiles(files: StorageFile[]): StorageFile[] {
    return files.map((f, i) => ({f, i}))
        .sort((a, b) => (a.f.ordering ?? 0) - (b.f.ordering ?? 0) || a.i - b.i)
        .map(x => x.f);
}

/**
 * Moves the file at `index` by `delta` places and numbers all files 10, 20, 30, … Returns the files whose
 * `ordering` changed, with the new value (copies), so only those need saving.
 */
export function reorder(sorted: StorageFile[], index: number, delta: number): StorageFile[] {
    const target = index + delta;
    if (index < 0 || index >= sorted.length || target < 0 || target >= sorted.length) return [];
    const list = [...sorted];
    const [moved] = list.splice(index, 1);
    list.splice(target, 0, moved);
    return list
        .map((f, i) => ({...f, ordering: (i + 1) * 10}))
        .filter(f => f.ordering !== sorted.find(o => o._id === f._id)?.ordering);
}

export function newDraft(files: StorageFile[]): FileDraft {
    return {
        nameKey: 'MEETING_INFO', customName: '', source: 'upload', path: '', url: '', extension: '',
        inFileList: true, hidden: false, existing: false, ordering: nextOrdering(files), upload: null,
    };
}

export function draftOf(file: StorageFile): FileDraft {
    const known = isKnownFileName(file.name);
    return {
        id: file._id,
        nameKey: known ? file.name! : '',
        customName: known ? '' : (file.name ?? ''),
        source: sourceOf(file),
        path: file.path ?? '',
        url: file.url ?? '',
        extension: file.extension ?? '',
        inFileList: !!file.in_file_list,
        hidden: !!file.hidden,
        existing: !!file.existing,
        ordering: file.ordering ?? 0,
        upload: null,
    };
}

export function draftName(draft: FileDraft): string {
    return (draft.nameKey || draft.customName).trim();
}

/** The record fields to send for a draft (the upload itself is sent separately). */
export function inputOf(draft: FileDraft, stored?: StorageFile): StorageFileInput {
    const input: StorageFileInput = {
        name: draftName(draft),
        in_file_list: draft.inFileList,
        hidden: draft.hidden,
        ordering: draft.ordering,
        path: '',
        url: '',
        extension: draft.extension.trim().toLowerCase().replace(/^\./, ''),
        existing: draft.existing,
    };
    switch (draft.source) {
        case 'url':
            input.url = draft.url.trim();
            input.extension = input.extension || extensionOf(input.url);
            break;
        case 'path': {
            const path = draft.path.trim();
            input.path = path && !path.startsWith('/') ? '/' + path : path;
            input.extension = input.extension || extensionOf(input.path ?? '');
            break;
        }
        case 'upload':
            // keep a previous upload; a new one replaces it after saving
            if (stored && isUploaded(stored)) {
                input.path = stored.path;
                input.extension = stored.extension ?? input.extension;
                input.existing = !!stored.existing;
            } else {
                input.existing = false;
                if (draft.upload) input.extension = extensionOf(draft.upload.name);
            }
            break;
    }
    return input;
}

/** Translation key (`FILE_MANAGEMENT.ERROR.*`) of the first problem with a draft, or null. */
export function validateDraft(draft: FileDraft): string | null {
    const name = draftName(draft);
    if (!name) return 'FILE_MANAGEMENT.ERROR.NAME_REQUIRED';
    if (name.length > 120) return 'FILE_MANAGEMENT.ERROR.NAME_TOO_LONG';
    if (draft.source === 'url' && !/^https?:\/\/[^\s/]+/i.test(draft.url.trim())) return 'FILE_MANAGEMENT.ERROR.URL_INVALID';
    if (draft.source === 'path') {
        const path = draft.path.trim();
        if (!path) return 'FILE_MANAGEMENT.ERROR.PATH_REQUIRED';
        if (path.includes('..') || path.includes('\\')) return 'FILE_MANAGEMENT.ERROR.PATH_INVALID';
    }
    if (draft.upload) {
        const problem = uploadProblem(draft.upload);
        if (problem) return problem;
    }
    return null;
}

/** Translation key of the reason a file can't be uploaded, or null. */
export function uploadProblem(file: Pick<File, 'name' | 'size'>): string | null {
    if (!FILE_UPLOAD_EXTENSIONS.includes(extensionOf(file.name))) return 'FILE_MANAGEMENT.ERROR.TYPE';
    if (file.size > FILE_UPLOAD_MAX_SIZE) return 'FILE_MANAGEMENT.ERROR.TOO_LARGE';
    return null;
}

/** Translation key for a failed request, from its HTTP status. */
export function errorKey(status: number | undefined): string {
    switch (status) {
        case 0: return 'FILE_MANAGEMENT.ERROR.OFFLINE';
        case 401:
        case 403: return 'FILE_MANAGEMENT.ERROR.FORBIDDEN';
        case 404: return 'FILE_MANAGEMENT.ERROR.NOT_FOUND';
        case 413: return 'FILE_MANAGEMENT.ERROR.TOO_LARGE';
        case 502: return 'FILE_MANAGEMENT.ERROR.STORE_UNAVAILABLE';
        case 415: return 'FILE_MANAGEMENT.ERROR.TYPE';
        case 503: return 'FILE_MANAGEMENT.ERROR.UPLOADS_UNAVAILABLE';
        default: return 'FILE_MANAGEMENT.ERROR.FAILED';
    }
}

/** "1,4 MB" style size for the editor. */
export function formatSize(bytes: number, locale = 'de'): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString(locale, {maximumFractionDigits: 0})} KB`;
    return `${(bytes / 1024 / 1024).toLocaleString(locale, {maximumFractionDigits: 1})} MB`;
}
