import {Injectable, OnDestroy} from '@angular/core';
import {BehaviorSubject, firstValueFrom, interval, Observable, Subscription} from 'rxjs';
import {ElectronService} from './electron.service';
import {CurrentMeetingService} from './current-meeting.service';
import {ImportFileRequest, ImportFileService} from '@swimresults/angular';

export interface FileMetadata {
    size: number;
    lastModified: Date;
}

/** What the automatic import does; RETRY: failed, but it will try again. */
export type AutoImportState = 'IDLE' | 'RUNNING' | 'DONE' | 'RETRY' | 'FAILED';

/** A watched file. Versions are "modified/size". */
interface Watch {
    filePath: string;
    /** version at the last check */
    seen: string | null;
    /** last version that needs no import anymore */
    done: string | null;
    attempts: number;
    nextAttempt: number;
}

const CHECK_INTERVAL_MS = 5_000;
const RETRY_DELAY_MS = 20_000;
/** For problems with the file or the import itself; without connection it's tried without limit. */
const MAX_ATTEMPTS = 5;
/** An import that sent nothing for this long counts as failed. */
const MAX_SILENCE_MS = 5 * 60_000;
const TEMPORARY_STATUS = [0, 401, 408, 429, 502, 503, 504];

@Injectable({
    providedIn: 'root'
})
export class FileWatcherService implements OnDestroy {
    // Per-importer state
    private filePathsMap = new Map<number, BehaviorSubject<string | null>>();
    private fileMetadataMap = new Map<number, BehaviorSubject<FileMetadata | null>>();
    private autoImportActiveMap = new Map<number, BehaviorSubject<boolean>>();
    private watcherSubscriptionsMap = new Map<number, Subscription>();
    private stateMap = new Map<number, BehaviorSubject<AutoImportState>>();
    private watches = new Map<number, Watch>();
    private changeLogMap = new Map<number, BehaviorSubject<string[]>>();

    // Global state
    private meetingSubscription?: Subscription;
    /** Only one at a time: all importers share one progress stream, and the server allows one import per meeting. */
    private running: {importerId: number, version: string, lastSign: number} | null = null;
    private streamCompletionSubscription?: Subscription;
    private currentMeetingId: string | null = null;
    private readonly autoImportFeatures: string[] = [
        'event',
        //'age_group',
        'heat',
        'result',
        'disqualification'
    ];
    private autoImportListType = 'result_list';

    constructor(
        private electronService: ElectronService,
        private importFileService: ImportFileService,
        private currentMeetingService: CurrentMeetingService
    ) {
        this.meetingSubscription = this.currentMeetingService.currentMeeting.subscribe(meeting => {
            this.currentMeetingId = meeting?.meet_id || null;
        });
    }

    // Get or create observables for a specific importer
    private getOrCreateFilePath$(importerId: number): BehaviorSubject<string | null> {
        if (!this.filePathsMap.has(importerId)) {
            this.filePathsMap.set(importerId, new BehaviorSubject<string | null>(null));
        }
        return this.filePathsMap.get(importerId)!;
    }

    private getOrCreateFileMetadata$(importerId: number): BehaviorSubject<FileMetadata | null> {
        if (!this.fileMetadataMap.has(importerId)) {
            this.fileMetadataMap.set(importerId, new BehaviorSubject<FileMetadata | null>(null));
        }
        return this.fileMetadataMap.get(importerId)!;
    }

    private getOrCreateAutoImportActive$(importerId: number): BehaviorSubject<boolean> {
        if (!this.autoImportActiveMap.has(importerId)) {
            this.autoImportActiveMap.set(importerId, new BehaviorSubject<boolean>(false));
        }
        return this.autoImportActiveMap.get(importerId)!;
    }

    private getOrCreateChangeLog$(importerId: number): BehaviorSubject<string[]> {
        if (!this.changeLogMap.has(importerId)) {
            this.changeLogMap.set(importerId, new BehaviorSubject<string[]>([]));
        }
        return this.changeLogMap.get(importerId)!;
    }

    // Public observable getters for specific importer
    currentFilePath$(importerId: number): Observable<string | null> {
        return this.getOrCreateFilePath$(importerId).asObservable();
    }

    fileMetadata$(importerId: number): Observable<FileMetadata | null> {
        return this.getOrCreateFileMetadata$(importerId).asObservable();
    }

    changeLog$(importerId: number): Observable<string[]> {
        return this.getOrCreateChangeLog$(importerId).asObservable();
    }

    autoImportActive$(importerId: number): Observable<boolean> {
        return this.getOrCreateAutoImportActive$(importerId).asObservable();
    }

    private getOrCreateState$(importerId: number): BehaviorSubject<AutoImportState> {
        if (!this.stateMap.has(importerId)) {
            this.stateMap.set(importerId, new BehaviorSubject<AutoImportState>('IDLE'));
        }
        return this.stateMap.get(importerId)!;
    }

    state$(importerId: number): Observable<AutoImportState> {
        return this.getOrCreateState$(importerId).asObservable();
    }

    private setState(importerId: number, state: AutoImportState): void {
        this.getOrCreateState$(importerId).next(state);
    }

    clearChangeLog(importerId: number): void {
        this.getOrCreateChangeLog$(importerId).next([]);
    }

    setAutoImportActive(importerId: number, active: boolean): void {
        const subject = this.getOrCreateAutoImportActive$(importerId);
        if (subject.getValue() === active) {
            return;
        }

        subject.next(active);
        this.appendToLog(importerId, `Auto import ${active ? 'aktiviert' : 'deaktiviert'}`);
    }

    enableAutoImport(importerId: number): void {
        this.setAutoImportActive(importerId, true);
    }

    disableAutoImport(importerId: number): void {
        this.setAutoImportActive(importerId, false);
    }

    toggleAutoImport(importerId: number): void {
        this.setAutoImportActive(importerId, !this.getOrCreateAutoImportActive$(importerId).getValue());
    }

    async openFileDialog(importerId: number): Promise<void> {
        const filePath = await this.electronService.openFileDialog();

        if (filePath) {
            this.setFile(importerId, filePath);
        }
    }

    private setFile(importerId: number, filePath: string): void {
        this.stopWatching(importerId);
        this.stopImport(importerId);

        this.getOrCreateFilePath$(importerId).next(filePath);
        // the file as it is now counts as done, only changes are imported
        const version = this.readVersion(importerId, filePath);
        this.watches.set(importerId, {filePath, seen: version, done: version, attempts: 0, nextAttempt: 0});
        this.setState(importerId, 'IDLE');

        this.startWatching(importerId);
    }

    private startWatching(importerId: number): void {
        this.watcherSubscriptionsMap.set(importerId, interval(CHECK_INTERVAL_MS).subscribe(() => this.check(importerId)));
    }

    private stopWatching(importerId: number): void {
        this.watcherSubscriptionsMap.get(importerId)?.unsubscribe();
        this.watcherSubscriptionsMap.delete(importerId);
        this.watches.delete(importerId);
    }

    /** Identifies the state of the file; null if it can't be read. Shows new metadata in the UI. */
    private readVersion(importerId: number, filePath: string): string | null {
        const stats = this.electronService.getFileStats(filePath);
        if (!stats) {
            return null;
        }
        const version = `${stats.mtimeMs}/${stats.size}`;
        if (this.watches.get(importerId)?.seen !== version) {
            this.appendToLog(importerId, `Dateiupdate erkannt um ${stats.mtime.toLocaleString()}`);
            this.getOrCreateFileMetadata$(importerId).next({size: stats.size, lastModified: stats.mtime});
        }
        return version;
    }

    /**
     * Imports a changed file as soon as it stays the same from one check to the next, because another program may still be
     * writing it. A version only counts as done after a finished import, so nothing gets lost if one fails or is running.
     */
    private check(importerId: number): void {
        const watch = this.watches.get(importerId);
        if (!watch) {
            return;
        }

        const running = this.running;
        if (running?.importerId === importerId && Date.now() - running.lastSign > MAX_SILENCE_MS) {
            this.finishAutoImport(importerId, 'Import antwortet nicht mehr');
        }

        const version = this.readVersion(importerId, watch.filePath);
        if (version === null) {
            return; // not there for a moment, e.g. while it's being replaced
        }
        if (version !== watch.seen) {
            watch.seen = version;
            watch.attempts = 0;
            watch.nextAttempt = 0;
            return;
        }
        if (version === watch.done) {
            return;
        }
        if (!this.getOrCreateAutoImportActive$(importerId).getValue()) {
            watch.done = version; // switched off: changes until now aren't imported later
            this.setState(importerId, 'IDLE');
            return;
        }
        if (this.running || Date.now() < watch.nextAttempt || watch.attempts >= MAX_ATTEMPTS) {
            return; // the next check comes back to it
        }
        void this.startAutoImport(importerId, watch, version);
    }

    private async startAutoImport(importerId: number, watch: Watch, version: string): Promise<void> {
        if (!this.currentMeetingId) {
            this.refuseAutoImport(importerId, watch, version, 'da keine Veranstaltung ausgewählt ist');
            return;
        }
        const fileExtension = this.detectFileExtension(watch.filePath);
        if (!fileExtension) {
            this.refuseAutoImport(importerId, watch, version, 'da der Dateityp nicht erkannt werden konnte');
            return;
        }
        const file = this.createFileFromPath(watch.filePath, fileExtension);
        if (!file) {
            this.running = {importerId, version, lastSign: Date.now()};
            this.finishAutoImport(importerId, 'die Datei konnte nicht gelesen werden');
            return;
        }
        if (this.readVersion(importerId, watch.filePath) !== version) {
            return; // changed while it was read
        }
        await this.executeAutoImport(importerId, version, file, fileExtension, this.currentMeetingId);
    }

    /** Trying again doesn't help until the file changes. */
    private refuseAutoImport(importerId: number, watch: Watch, version: string, reason: string): void {
        watch.done = version;
        this.appendToLog(importerId, `Automatischer Import übersprungen, ${reason}`);
        this.setState(importerId, 'FAILED');
    }

    private async executeAutoImport(importerId: number, version: string, file: File, fileExtension: string, meeting: string): Promise<void> {
        const running = this.running = {importerId, version, lastSign: Date.now()};
        this.setState(importerId, 'RUNNING');

        // Reset and prepare stream
        this.importFileService.closeStream();
        const sessionId = this.importFileService.generateStreamId();

        const request: ImportFileRequest = {
            url: '',
            text: '',
            file_extension: fileExtension.toUpperCase(),
            file_type: this.autoImportListType.toUpperCase(),
            exclude_events: [],
            include_events: [],
            meeting,
            session_id: sessionId,
            features: [...this.autoImportFeatures]
        };

        try {
            await this.importFileService.openStream(sessionId);
            if (this.running !== running) return;
            this.setupStreamCompletionWatcher(importerId);
            this.appendToLog(importerId, 'Automatischer Import gestartet');

            await firstValueFrom(this.importFileService.importFile(request, file));
        } catch (error) {
            if (this.running !== running) return;
            console.error('Auto import failed', error);
            const status = (error as {status?: number} | null)?.status;
            if (status === 409) {
                this.finishAutoImport(importerId, 'es läuft bereits ein anderer Import für diese Veranstaltung', true);
            } else if (status === undefined || TEMPORARY_STATUS.includes(status)) {
                this.finishAutoImport(importerId, 'SwimResults ist nicht erreichbar', true);
            } else {
                this.finishAutoImport(importerId, `HTTP ${status}`);
            }
        }
    }

    private setupStreamCompletionWatcher(importerId: number): void {
        const sub = new Subscription();
        this.streamCompletionSubscription = sub;

        sub.add(this.importFileService.log$.subscribe(event => {
            this.signOfLife();
            if (event.level === 'error') {
                this.appendToLog(importerId, event.message);
            }
        }));

        sub.add(this.importFileService.progress$.subscribe(event => {
            this.signOfLife();
            if (this.extractProgress(event) >= 100) {
                this.finishAutoImport(importerId);
            }
        }));

        sub.add(this.importFileService.connection$.subscribe(active => {
            if (!active) {
                this.finishAutoImport(importerId, 'der Import wurde nicht beendet');
            }
        }));
    }

    private signOfLife(): void {
        if (this.running) this.running.lastSign = Date.now();
    }

    /**
     * End of an import; without `problem` it was successful, otherwise it's tried again later. `temporary`: not the fault of
     * the file, so it's tried until it works.
     */
    private finishAutoImport(importerId: number, problem?: string, temporary = false): void {
        const running = this.running;
        if (running?.importerId !== importerId) {
            return;
        }
        this.stopImport(importerId);

        const watch = this.watches.get(importerId);
        if (!watch) {
            return;
        }
        if (!problem) {
            watch.done = running.version;
            watch.attempts = 0;
            this.appendToLog(importerId, 'Automatischer Import abgeschlossen');
            this.setState(importerId, 'DONE');
            return;
        }

        if (!temporary) watch.attempts++;
        const giveUp = watch.attempts >= MAX_ATTEMPTS;
        watch.nextAttempt = Date.now() + RETRY_DELAY_MS;
        this.appendToLog(importerId, `Automatischer Import fehlgeschlagen: ${problem}. `
            + (giveUp ? 'Nächster Versuch, wenn sich die Datei ändert.' : `Nächster Versuch in ${RETRY_DELAY_MS / 1000} Sekunden.`));
        this.setState(importerId, giveUp ? 'FAILED' : 'RETRY');
    }

    /** Ends the running import of this importer in the app; the server isn't affected. */
    private stopImport(importerId: number): void {
        if (this.running?.importerId !== importerId) {
            return;
        }
        this.running = null;
        this.streamCompletionSubscription?.unsubscribe();
        this.streamCompletionSubscription = undefined;
        this.importFileService.closeStream();
    }

    private extractProgress(event: any): number {
        if (!event) {
            return 0;
        }
        if (typeof event.progress === 'number') {
            return event.progress;
        }
        if (typeof event.percentage === 'number') {
            return event.percentage;
        }
        if (typeof event.current === 'number' && typeof event.total === 'number' && event.total > 0) {
            return (event.current / event.total) * 100;
        }
        return 0;
    }

    private detectFileExtension(filePath: string): string | null {
        const lower = filePath.toLowerCase();

        if (lower.endsWith('.lef') || lower.endsWith('.lxf')) {
            return 'LEF';
        }

        if (lower.endsWith('.dsv') || lower.endsWith('.dsv6') || lower.endsWith('.dsv7')) {
            return 'DSV';
        }

        if (lower.endsWith('.pdf')) {
            return 'PDF';
        }

        if (lower.endsWith('.txt')) {
            return 'PDF_TXT';
        }

        return null;
    }

    private createFileFromPath(filePath: string, extension: string): File | null {
        if (!this.electronService.isElectron || !this.electronService.fs) {
            return null;
        }

        try {
            const fileBuffer = this.electronService.fs.readFileSync(filePath);
            const fileName = this.extractFileName(filePath);
            const mimeType = this.mapExtensionToMimeType(extension);

            // Wrap Node buffer as Uint8Array to satisfy File ctor typing
            return new File([new Uint8Array(fileBuffer)], fileName, {type: mimeType});
        } catch (error) {
            console.error('Error preparing file for import:', error);
            return null;
        }
    }

    private extractFileName(filePath: string): string {
        const parts = filePath.split(/[/\\]/);
        return parts[parts.length - 1] || 'import-file';
    }

    private mapExtensionToMimeType(extension: string): string {
        switch (extension) {
            case 'pdf':
                return 'application/pdf';
            case 'lef':
            case 'lxf':
            case 'dsv':
            case 'dsv6':
            case 'dsv7':
            case 'pdf_txt':
                return 'text/plain';
            default:
                return 'application/octet-stream';
        }
    }

    private appendToLog(importerId: number, message: string): void {
        const log = `${new Date().toLocaleString()} > ${message}`;
        const subject = this.getOrCreateChangeLog$(importerId);
        subject.next([...subject.getValue(), log]);
    }

    clearFile(importerId: number): void {
        this.stopWatching(importerId);
        this.stopImport(importerId);
        this.setState(importerId, 'IDLE');
        this.getOrCreateFilePath$(importerId).next(null);
        this.getOrCreateFileMetadata$(importerId).next(null);
    }

    ngOnDestroy(): void {
        // Clean up all watchers
        this.watcherSubscriptionsMap.forEach(sub => sub.unsubscribe());
        this.watcherSubscriptionsMap.clear();

        this.streamCompletionSubscription?.unsubscribe();

        if (this.meetingSubscription) {
            this.meetingSubscription.unsubscribe();
        }
    }
}

