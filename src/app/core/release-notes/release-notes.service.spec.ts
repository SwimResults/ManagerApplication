import {TestBed} from '@angular/core/testing';
import {HttpTestingController} from '@angular/common/http/testing';
import {of} from 'rxjs';
import {RELEASE_NOTES_SEEN_KEY, ReleaseNotesService} from './release-notes.service';
import {ElectronService} from '../service/electron.service';
import {DialogService} from '../service/dialog/dialog.service';
import {ReleaseNotesFile} from './release-notes.functions';

const FILE: ReleaseNotesFile = {
  releases: [
    {version: 'next', date: null, items: [{type: 'new', de: 'Bald', en: 'Soon'}]},
    {version: '1.1.0', date: '2026-12-10', items: [{type: 'new', de: 'Zwei', en: 'Two'}]},
    {version: '1.0.0', date: '2026-12-05', items: [{type: 'new', de: 'Eins', en: 'One'}]},
  ]
};

describe('ReleaseNotesService', () => {
  let service: ReleaseNotesService;
  let http: HttpTestingController;
  let dialogs: jasmine.SpyObj<DialogService>;
  let version: string;

  async function flushFile(run: Promise<void>, body: object = FILE) {
    // the version is awaited before the file is requested
    await Promise.resolve();
    await Promise.resolve();
    http.match('./release-notes.json').forEach(r => r.flush(body));
    await run;
  }

  beforeEach(() => {
    version = '1.1.0';
    localStorage.removeItem(RELEASE_NOTES_SEEN_KEY);
    dialogs = jasmine.createSpyObj<DialogService>('DialogService', ['openReleaseNotes']);
    dialogs.openReleaseNotes.and.returnValue(of(undefined));
    TestBed.configureTestingModule({
      providers: [
        {provide: ElectronService, useValue: {isElectron: false, getAppVersion: () => Promise.resolve(version)}},
        {provide: DialogService, useValue: dialogs},
      ]
    });
    service = TestBed.inject(ReleaseNotesService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => localStorage.removeItem(RELEASE_NOTES_SEEN_KEY));

  it('shows skipped versions once and remembers them when closed', async () => {
    localStorage.setItem(RELEASE_NOTES_SEEN_KEY, '0.9.0');
    await flushFile(service.showOnStart());
    const data = dialogs.openReleaseNotes.calls.mostRecent().args[0];
    expect(data.mode).toBe('new');
    expect(data.entries.map(e => e.version)).toEqual(['1.1.0', '1.0.0']);
    expect(localStorage.getItem(RELEASE_NOTES_SEEN_KEY)).toBe('1.1.0');
  });

  it('does nothing when already seen, and only once per start', async () => {
    localStorage.setItem(RELEASE_NOTES_SEEN_KEY, '1.1.0');
    await flushFile(service.showOnStart());
    await service.showOnStart();
    expect(dialogs.openReleaseNotes).not.toHaveBeenCalled();
  });

  it('dev builds show the upcoming notes and store the dev key', async () => {
    version = '1.2.0-dev4';
    await flushFile(service.showOnStart());
    expect(dialogs.openReleaseNotes.calls.mostRecent().args[0].entries.map(e => e.version)).toEqual(['next']);
    expect(localStorage.getItem(RELEASE_NOTES_SEEN_KEY)).toBe('dev:1.2.0');
  });

  it('unknown version (browser) shows nothing on start, but the history has everything', async () => {
    version = 'unknown';
    await service.showOnStart();
    expect(dialogs.openReleaseNotes).not.toHaveBeenCalled();
    await flushFile(service.openHistory());
    const data = dialogs.openReleaseNotes.calls.mostRecent().args[0];
    expect(data.mode).toBe('history');
    expect(data.appVersion).toBeNull();
    expect(data.entries.map(e => e.version)).toEqual(['next', '1.1.0', '1.0.0']);
  });

  it('a missing file shows nothing and marks nothing as seen', async () => {
    const run = service.showOnStart();
    await Promise.resolve();
    await Promise.resolve();
    http.match('./release-notes.json').forEach(r => r.flush('missing', {status: 404, statusText: 'Not Found'}));
    await run;
    expect(dialogs.openReleaseNotes).not.toHaveBeenCalled();
    expect(localStorage.getItem(RELEASE_NOTES_SEEN_KEY)).toBeNull();
  });
});
