import {StorageFile} from '@swimresults/angular';
import {
    draftOf, errorKey, extensionOf, fileLink, inputOf, isUploaded, newDraft, nextOrdering, reorder, sortFiles,
    sourceOf, uploadProblem, validateDraft,
} from './files.functions';

const ID = '6b18f0963d58765003542369';
const file = (fields: Partial<StorageFile> = {}): StorageFile => ({
    _id: ID, meeting: 'IMS25', name: 'RESULTS_LIST', added_at: '', updated_at: '', ...fields,
});

describe('files.functions', () => {
    it('builds the link the apps open', () => {
        expect(fileLink(file({path: '/IMS25/a.pdf'}))).toBe('https://download.swimresults.de/IMS25/a.pdf');
        expect(fileLink(file({path: '/IMS25/a.pdf', url: 'https://example.org/x'}))).toBe('https://example.org/x');
        expect(fileLink(file())).toBe('');
    });

    it('tells uploads from other paths and links', () => {
        const uploaded = file({path: `/uploads/IMS25/${ID}/a.pdf`});
        expect(isUploaded(uploaded)).toBeTrue();
        expect(sourceOf(uploaded)).toBe('upload');
        expect(isUploaded(file({path: '/uploads/IMS25/other/a.pdf'}))).toBeFalse();
        expect(isUploaded(file({path: `/IMS25/uploads/${ID}/a.pdf`}))).toBeFalse();
        expect(sourceOf(file({path: '/IMS25/Protokoll.pdf'}))).toBe('path');
        expect(sourceOf(file({url: 'https://example.org'}))).toBe('url');
        expect(sourceOf(file())).toBe('upload'); // announced, nothing attached yet
    });

    it('reads extensions from names, paths and urls', () => {
        expect(extensionOf('Protokoll.PDF')).toBe('pdf');
        expect(extensionOf('/IMS25/meet.lef')).toBe('lef');
        expect(extensionOf('https://example.org/a.zip?x=1#y')).toBe('zip');
        expect(extensionOf('https://example.org/page')).toBe('');
        expect(extensionOf('.hidden')).toBe('');
    });

    it('sorts by ordering and appends new files at the end', () => {
        const files = [file({_id: 'b', ordering: 20}), file({_id: 'a', ordering: 10}), file({_id: 'c'})];
        expect(sortFiles(files).map(f => f._id)).toEqual(['c', 'a', 'b']);
        expect(nextOrdering(files)).toBe(30);
        expect(nextOrdering([])).toBe(10);
    });

    it('reorders and returns only the changed files', () => {
        const sorted = [file({_id: 'a', ordering: 10}), file({_id: 'b', ordering: 20}), file({_id: 'c', ordering: 30})];
        expect(reorder(sorted, 2, -1).map(f => [f._id, f.ordering])).toEqual([['c', 20], ['b', 30]]);
        expect(reorder(sorted, 0, -1)).toEqual([]);
        expect(reorder(sorted, 2, 1)).toEqual([]);
        // all 0 (old data): everything gets numbered
        const unnumbered = [file({_id: 'a'}), file({_id: 'b'})];
        expect(reorder(unnumbered, 1, -1).map(f => [f._id, f.ordering])).toEqual([['b', 10], ['a', 20]]);
    });

    it('turns a stored file into a draft and back', () => {
        const stored = file({name: 'Hallenplan', path: `/uploads/IMS25/${ID}/plan.pdf`, extension: 'pdf', existing: true, in_file_list: true, ordering: 40});
        const draft = draftOf(stored);
        expect(draft.nameKey).toBe('');
        expect(draft.customName).toBe('Hallenplan');
        expect(draft.source).toBe('upload');
        // editing without a new file keeps the upload
        expect(inputOf(draft, stored)).toEqual(jasmine.objectContaining({
            name: 'Hallenplan', path: stored.path, existing: true, extension: 'pdf', url: '', ordering: 40,
        }));
        // switching to a link clears the path (the server then deletes the upload)
        draft.source = 'url';
        draft.url = 'https://example.org/plan.pdf';
        expect(inputOf(draft, stored)).toEqual(jasmine.objectContaining({path: '', url: 'https://example.org/plan.pdf', extension: 'pdf'}));
    });

    it('creates a new file as announced until its upload arrives', () => {
        const draft = newDraft([]);
        draft.upload = new File(['%PDF'], 'Protokoll.pdf');
        expect(inputOf(draft)).toEqual(jasmine.objectContaining({name: 'MEETING_INFO', existing: false, extension: 'pdf', path: '', ordering: 10}));
    });

    it('normalizes paths', () => {
        const draft = {...newDraft([]), source: 'path' as const, path: 'IMS25/Protokoll.pdf', existing: true};
        expect(inputOf(draft)).toEqual(jasmine.objectContaining({path: '/IMS25/Protokoll.pdf', extension: 'pdf', existing: true}));
    });

    it('validates drafts', () => {
        const base = newDraft([]);
        expect(validateDraft(base)).toBeNull();
        expect(validateDraft({...base, nameKey: '', customName: ' '})).toBe('FILE_MANAGEMENT.ERROR.NAME_REQUIRED');
        expect(validateDraft({...base, source: 'url', url: 'javascript:alert(1)'})).toBe('FILE_MANAGEMENT.ERROR.URL_INVALID');
        expect(validateDraft({...base, source: 'path', path: ''})).toBe('FILE_MANAGEMENT.ERROR.PATH_REQUIRED');
        expect(validateDraft({...base, source: 'path', path: '/IMS25/../x.pdf'})).toBe('FILE_MANAGEMENT.ERROR.PATH_INVALID');
        expect(validateDraft({...base, upload: new File(['x'], 'evil.php')})).toBe('FILE_MANAGEMENT.ERROR.TYPE');
    });

    it('checks uploads before sending them', () => {
        expect(uploadProblem({name: 'a.pdf', size: 10})).toBeNull();
        expect(uploadProblem({name: 'a.html', size: 10})).toBe('FILE_MANAGEMENT.ERROR.TYPE');
        expect(uploadProblem({name: 'a.pdf', size: 51 * 1024 * 1024})).toBe('FILE_MANAGEMENT.ERROR.TOO_LARGE');
    });

    it('maps HTTP errors', () => {
        expect(errorKey(0)).toBe('FILE_MANAGEMENT.ERROR.OFFLINE');
        expect(errorKey(403)).toBe('FILE_MANAGEMENT.ERROR.FORBIDDEN');
        expect(errorKey(413)).toBe('FILE_MANAGEMENT.ERROR.TOO_LARGE');
        expect(errorKey(415)).toBe('FILE_MANAGEMENT.ERROR.TYPE');
        expect(errorKey(502)).toBe('FILE_MANAGEMENT.ERROR.STORE_UNAVAILABLE');
        expect(errorKey(503)).toBe('FILE_MANAGEMENT.ERROR.UPLOADS_UNAVAILABLE');
        expect(errorKey(500)).toBe('FILE_MANAGEMENT.ERROR.FAILED');
    });
});
