import {discardPeriodicTasks, fakeAsync, TestBed, tick} from '@angular/core/testing';
import {HttpErrorResponse} from '@angular/common/http';
import {BehaviorSubject, of, Subject, throwError} from 'rxjs';
import {ImportFileService} from '@swimresults/angular';

import {AutoImportState, FileWatcherService} from './file-watcher.service';
import {ElectronService} from './electron.service';
import {CurrentMeetingService} from './current-meeting.service';

describe('FileWatcherService', () => {
    let service: FileWatcherService;
    let file: {mtime: number, content: string} | null;
    let api: any;
    let state: AutoImportState;
    let imported: string[];
    let meeting: BehaviorSubject<any>;

    beforeEach(() => {
        file = {mtime: 1000, content: 'a'};
        imported = [];
        api = {
            progress$: new Subject(), log$: new Subject(), connection$: new Subject(),
            closeStream: jasmine.createSpy('closeStream').and.callFake(() => api.connection$.next(false)),
            generateStreamId: () => 'id',
            openStream: jasmine.createSpy('openStream').and.callFake(() => Promise.resolve()),
            importFile: jasmine.createSpy('importFile').and.callFake(() => of(null)),
        };
        const electron = {
            isElectron: true,
            openFileDialog: () => Promise.resolve('/x/result.lef'),
            getFileStats: () => file && {mtimeMs: file.mtime, mtime: new Date(file.mtime), size: file.content.length},
            fs: {readFileSync: () => { imported.push(file!.content); return new TextEncoder().encode(file!.content); }},
        };
        meeting = new BehaviorSubject<any>({meet_id: 'T26'});
        TestBed.configureTestingModule({
            providers: [
                {provide: ImportFileService, useValue: api},
                {provide: ElectronService, useValue: electron},
                {provide: CurrentMeetingService, useValue: {currentMeeting: meeting}},
            ]
        });
        service = TestBed.inject(FileWatcherService);
    });

    function watch(importer = 1) {
        void service.openFileDialog(importer);
        service.enableAutoImport(importer);
        service.state$(1).subscribe(s => state = s);
        tick();
    }
    const change = (content: string) => file = {mtime: (file?.mtime ?? 0) + 1000, content};
    const finish = () => { api.progress$.next({progress: 100}); tick(); };

    it('imports a change once, but not the file as it was selected', fakeAsync(() => {
        watch();
        tick(20_000);
        expect(imported).toEqual([]);
        change('new');
        tick(10_000);
        expect(imported).toEqual(['new']);
        expect(state).toBe('RUNNING');
        finish();
        expect(state).toBe('DONE');
        tick(60_000);
        expect(imported).toEqual(['new']);
        discardPeriodicTasks();
    }));

    it('waits until the file is complete', fakeAsync(() => {
        watch();
        for (const part of ['1', '12', '123']) {
            change(part);
            tick(5_000);
        }
        expect(imported).toEqual([]);
        tick(5_000);
        expect(imported).toEqual(['123']);
        discardPeriodicTasks();
    }));

    it('tries a failed import again', fakeAsync(() => {
        watch();
        api.importFile.and.returnValue(throwError(() => new HttpErrorResponse({status: 500})));
        change('new');
        tick(10_000);
        expect(state).toBe('RETRY');
        api.importFile.and.returnValue(of(null));
        tick(25_000);
        finish();
        expect(imported).toEqual(['new', 'new']);
        expect(state).toBe('DONE');
        discardPeriodicTasks();
    }));

    it('imports a change that happened during a running import', fakeAsync(() => {
        watch();
        change('first');
        tick(10_000);
        change('second');
        tick(60_000);
        expect(imported).toEqual(['first']);
        finish();
        tick(5_000);
        expect(imported).toEqual(['first', 'second']);
        discardPeriodicTasks();
    }));

    it('gives up a broken file after five attempts, until it changes', fakeAsync(() => {
        watch();
        change('broken');
        for (let i = 0; i < 20; i++) {
            tick(30_000);
            api.connection$.next(false); // the import ended without progress 100
        }
        expect(imported.length).toBe(5);
        expect(state).toBe('FAILED');
        change('repaired');
        tick(10_000);
        finish();
        expect(imported.length).toBe(6);
        expect(state).toBe('DONE');
        discardPeriodicTasks();
    }));

    it('waits without limit for another import (409) and for the network', fakeAsync(() => {
        watch();
        api.importFile.and.returnValue(throwError(() => new HttpErrorResponse({status: 409})));
        change('new');
        tick(10 * 60_000);
        api.openStream.and.callFake(() => Promise.reject(new TypeError('Failed to fetch')));
        tick(10 * 60_000);
        expect(state).toBe('RETRY');
        api.openStream.and.callFake(() => Promise.resolve());
        api.importFile.and.returnValue(of(null));
        tick(25_000);
        finish();
        expect(state).toBe('DONE');
        discardPeriodicTasks();
    }));

    it('tries again if an import never ends', fakeAsync(() => {
        watch();
        change('new');
        tick(10_000);
        tick(5 * 60_000 + 30_000);
        expect(imported.length).toBe(2);
        discardPeriodicTasks();
    }));

    it('runs only one import at a time', fakeAsync(() => {
        watch(1);
        watch(2);
        change('new');
        tick(30_000);
        expect(imported.length).toBe(1);
        finish();
        tick(5_000);
        expect(imported.length).toBe(2);
        discardPeriodicTasks();
    }));

    it('does not import changes made while it was switched off', fakeAsync(() => {
        watch();
        service.disableAutoImport(1);
        change('new');
        tick(20_000);
        service.enableAutoImport(1);
        tick(20_000);
        expect(imported).toEqual([]);
        discardPeriodicTasks();
    }));

    it('ignores a file that is missing for a moment', fakeAsync(() => {
        watch();
        file = null;
        tick(10_000);
        file = {mtime: 5000, content: 'new'};
        tick(10_000);
        expect(imported).toEqual(['new']);
        discardPeriodicTasks();
    }));
});
