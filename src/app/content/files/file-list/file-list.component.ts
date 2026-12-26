import {Component, DestroyRef, ElementRef, inject, OnInit, ViewChild, ChangeDetectionStrategy} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {HttpErrorResponse} from '@angular/common/http';
import {FormsModule} from '@angular/forms';
import {UpperCasePipe} from '@angular/common';
import {MatIcon} from '@angular/material/icon';
import {MatTooltip} from '@angular/material/tooltip';
import {MatProgressBar} from '@angular/material/progress-bar';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {concat, Observable, of, switchMap, toArray} from 'rxjs';
import {FILE_UPLOAD_EXTENSIONS, FILE_UPLOAD_MAX_SIZE, FileService, MeetingImpl, StorageFile} from '@swimresults/angular';
import {GroupBoxComponent} from '../../../layout/group-box/group-box.component';
import {CurrentMeetingService} from '../../../core/service/current-meeting.service';
import {AuthService} from '../../../core/service/auth.service';
import {ElectronService} from '../../../core/service/electron.service';
import {SnackBarService} from '../../../core/service/ui/snack-bar.service';
import {ActiveViewModeDirective} from '../../../core/directive/active-view-mode.directive';
import {fileTypes} from '../../../core/constant/file-types.constant';
import {
    draftName, draftOf, errorKey, FileDraft, fileLink, formatSize, inputOf, isKnownFileName, isUploaded,
    KNOWN_FILE_NAMES, newDraft, reorder, sortFiles, sourceOf, uploadProblem, validateDraft,
} from '../files.functions';

/**
 * The selected meeting's file list as the apps show it: add, edit, reorder and delete files, upload a file or link
 * one that is already on the download server or elsewhere. Needs a manager of the meeting or an admin.
 */
@Component({
    selector: 'sr-file-list',
    imports: [FormsModule, UpperCasePipe, MatIcon, MatTooltip, MatProgressBar, TranslatePipe, GroupBoxComponent, ActiveViewModeDirective],
    templateUrl: './file-list.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './file-list.component.scss'
})
export class FileListComponent implements OnInit {
    private fileService = inject(FileService);
    private currentMeetingService = inject(CurrentMeetingService);
    private authService = inject(AuthService);
    private snackBar = inject(SnackBarService);
    private translate = inject(TranslateService);
    private electronService = inject(ElectronService);
    private destroyRef = inject(DestroyRef);

    @ViewChild('rowUpload') rowUploadInput?: ElementRef<HTMLInputElement>;

    readonly knownNames = KNOWN_FILE_NAMES;
    readonly accept = FILE_UPLOAD_EXTENSIONS.map(e => '.' + e).join(',');
    readonly maxSize = formatSize(FILE_UPLOAD_MAX_SIZE);

    meeting?: MeetingImpl;
    authenticated = false;
    files: StorageFile[] = [];
    loading = false;
    /** translation key of the last load error */
    loadError?: string;
    /** the server answered 503 to an upload: uploads are not set up there */
    uploadsUnavailable = false;

    draft?: FileDraft;
    draftError?: string;
    saving = false;
    /** id of the file being uploaded (also for uploads from the table) and the progress in percent */
    uploadingId?: string;
    uploadProgress = 0;
    /** id of the file whose delete button waits for the second click */
    confirmDeleteId?: string;
    busyId?: string;
    private rowUploadTarget?: StorageFile;

    ngOnInit() {
        this.authService.isAuthenticated.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(authed => {
            const changed = authed !== this.authenticated;
            this.authenticated = authed;
            if (changed && authed) this.load();
        });
        this.currentMeetingService.currentMeeting.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(meeting => {
            this.meeting = meeting?.meet_id ? meeting : undefined;
            this.draft = undefined;
            this.files = [];
            this.load();
        });
    }

    load() {
        const meetId = this.meeting?.meet_id;
        if (!meetId || !this.authenticated) return;
        this.loading = true;
        this.fileService.getFilesOfMeeting(meetId).subscribe({
            next: files => {
                if (meetId !== this.meeting?.meet_id) return;
                this.files = sortFiles(files);
                this.loading = false;
                this.loadError = undefined;
            },
            error: (err: HttpErrorResponse) => {
                this.loading = false;
                this.loadError = errorKey(err.status);
            }
        });
    }

    // --- table ---

    displayName(file: StorageFile): string {
        if (isKnownFileName(file.name)) return this.translate.instant('FILES.FILE_NAMES.' + file.name);
        return file.name ?? '';
    }

    isCustomName(file: StorageFile): boolean {
        return !isKnownFileName(file.name);
    }

    link(file: StorageFile): string {
        return fileLink(file);
    }

    open(file: StorageFile) {
        const url = fileLink(file);
        if (url) this.electronService.openExternal(url);
    }

    isUploadedFile(file: StorageFile): boolean {
        return isUploaded(file);
    }

    icon(file: StorageFile): string {
        if (file.url) return 'link';
        return fileTypes.get(file.extension ?? '')?.icon ?? 'draft';
    }

    sourceKey(file: StorageFile): string {
        if (!file.url && !file.path) return 'FILE_MANAGEMENT.SOURCE.NONE';
        return 'FILE_MANAGEMENT.SOURCE.' + sourceOf(file).toUpperCase();
    }

    /** What the file column shows below the name: the file name, the path or the link. */
    location(file: StorageFile): string {
        if (file.url) return file.url;
        if (!file.path) return '';
        return isUploaded(file) ? file.path.slice(file.path.lastIndexOf('/') + 1) : file.path;
    }

    move(index: number, delta: number) {
        const meetId = this.meeting?.meet_id;
        const changed = reorder(this.files, index, delta);
        if (!meetId || changed.length === 0) return;
        this.busyId = 'order';
        concat(...changed.map(f => this.fileService.updateFile(meetId, f._id, inputOf(draftOf(f), f))))
            .pipe(toArray())
            .subscribe({
                next: () => {
                    this.busyId = undefined;
                    this.load();
                },
                error: err => this.failed(err)
            });
    }

    delete(file: StorageFile) {
        const meetId = this.meeting?.meet_id;
        if (!meetId) return;
        if (this.confirmDeleteId !== file._id) {
            this.confirmDeleteId = file._id;
            return;
        }
        this.confirmDeleteId = undefined;
        this.busyId = file._id;
        this.fileService.deleteFile(meetId, file._id).subscribe({
            next: () => {
                this.busyId = undefined;
                if (this.draft?.id === file._id) this.draft = undefined;
                this.snackBar.openAndTranslate('FILE_MANAGEMENT.DELETED');
                this.load();
            },
            error: err => this.failed(err)
        });
    }

    /** Upload button in a row: pick a file and replace that record's file right away. */
    pickRowUpload(file: StorageFile) {
        this.rowUploadTarget = file;
        const input = this.rowUploadInput?.nativeElement;
        if (!input) return;
        input.value = '';
        input.click();
    }

    rowUploadChosen(event: Event) {
        const chosen = (event.target as HTMLInputElement).files?.[0];
        const target = this.rowUploadTarget;
        const meetId = this.meeting?.meet_id;
        this.rowUploadTarget = undefined;
        if (!chosen || !target || !meetId) return;
        const problem = uploadProblem(chosen);
        if (problem) {
            this.snackBar.openAndTranslate(problem);
            return;
        }
        this.upload(meetId, target._id, chosen).subscribe({
            next: () => {
                this.snackBar.openAndTranslate('FILE_MANAGEMENT.UPLOADED');
                this.load();
            },
            error: err => this.failed(err)
        });
    }

    // --- editor ---

    add() {
        this.draft = newDraft(this.files);
        this.draftError = undefined;
    }

    edit(file: StorageFile) {
        this.draft = draftOf(file);
        this.draftError = undefined;
    }

    cancel() {
        this.draft = undefined;
        this.draftError = undefined;
    }

    get editedFile(): StorageFile | undefined {
        return this.draft?.id ? this.files.find(f => f._id === this.draft!.id) : undefined;
    }

    draftUploadChosen(event: Event) {
        if (!this.draft) return;
        this.draft.upload = (event.target as HTMLInputElement).files?.[0] ?? null;
        this.draftError = this.draft.upload ? uploadProblem(this.draft.upload) ?? undefined : undefined;
    }

    draftUploadDropped(event: DragEvent) {
        event.preventDefault();
        const dropped = event.dataTransfer?.files?.[0];
        if (!this.draft || !dropped) return;
        this.draft.source = 'upload';
        this.draft.upload = dropped;
        this.draftError = uploadProblem(dropped) ?? undefined;
    }

    sizeOf(file: File): string {
        return formatSize(file.size, this.translate.currentLang() || 'de');
    }

    /** Saves the record, then uploads the chosen file. If only the upload fails, the record stays (as announced). */
    save() {
        const draft = this.draft;
        const meetId = this.meeting?.meet_id;
        if (!draft || !meetId) return;
        this.draftError = validateDraft(draft) ?? undefined;
        if (this.draftError) return;

        const stored = this.editedFile;
        const input = inputOf(draft, stored);
        const saveRecord: Observable<StorageFile> = draft.id
            ? this.fileService.updateFile(meetId, draft.id, input)
            : this.fileService.addFile(meetId, input);

        this.saving = true;
        saveRecord.pipe(
            switchMap(saved => {
                draft.id = saved._id; // a retry after a failed upload updates instead of creating again
                return draft.source === 'upload' && draft.upload ? this.upload(meetId, saved._id, draft.upload) : of(saved);
            })
        ).subscribe({
            next: () => {
                this.saving = false;
                this.draft = undefined;
                this.snackBar.openAndTranslate('FILE_MANAGEMENT.SAVED');
                this.load();
            },
            error: (err: HttpErrorResponse) => {
                this.saving = false;
                this.draftError = errorKey(err.status);
                if (err.status === 503) this.uploadsUnavailable = true;
                this.load();
            }
        });
    }

    get draftTitle(): string {
        return this.draft?.id ? 'FILE_MANAGEMENT.EDIT_TITLE' : 'FILE_MANAGEMENT.NEW_TITLE';
    }

    get draftHasName(): boolean {
        return !!this.draft && !!draftName(this.draft);
    }

    private upload(meetId: string, id: string, file: File): Observable<StorageFile> {
        this.uploadingId = id;
        this.uploadProgress = 0;
        return new Observable<StorageFile>(subscriber => {
            const sub = this.fileService.uploadFileContent(meetId, id, file, undefined, p => this.uploadProgress = p)
                .subscribe({
                    next: v => subscriber.next(v),
                    error: (err: HttpErrorResponse) => {
                        this.uploadingId = undefined;
                        if (err.status === 503) this.uploadsUnavailable = true;
                        subscriber.error(err);
                    },
                    complete: () => {
                        this.uploadingId = undefined;
                        subscriber.complete();
                    }
                });
            return () => sub.unsubscribe();
        });
    }

    private failed(err: HttpErrorResponse) {
        this.busyId = undefined;
        console.error(err);
        this.snackBar.openAndTranslate(errorKey(err?.status));
        this.load();
    }
}
