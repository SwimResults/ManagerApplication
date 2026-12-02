import {TestBed} from '@angular/core/testing';
import {HttpErrorResponse} from '@angular/common/http';
import {BehaviorSubject, Observable, of, Subject, throwError} from 'rxjs';
import {OAuthService} from 'angular-oauth2-oidc';
import {MeetingImpl, MeetingSettings, MeetingSettingsConflict, MeetingSettingsInfo, MeetingSettingsService} from '@swimresults/angular';
import {AuthService} from '../service/auth.service';
import {CurrentMeetingService} from '../service/current-meeting.service';
import {ElectronService} from '../service/electron.service';
import {MeetingSettingsSyncService, SyncableKind} from './meeting-settings-sync.service';
import {sameJson, syncedState, SyncState} from './settings-sync.functions';

interface Data { items: number[] }

/** In-memory kind: one data object and state per meeting. */
class FakeKind implements SyncableKind<Data> {
  readonly kind = 'fake';
  data: Record<string, Data> = {};
  state: Record<string, SyncState> = {};
  readonly changes = new Subject<string>();
  readonly localChanges = this.changes.asObservable();
  whenLoaded = () => Promise.resolve();

  getLocal(meetId: string) {
    const data = structuredClone(this.data[meetId] ?? {items: []});
    return {data, hasData: data.items.length > 0, state: this.state[meetId]};
  }
  sameAsLocal(meetId: string, data: unknown) {
    return sameJson(data, this.getLocal(meetId).data);
  }
  async applyServer(meetId: string, data: unknown, version: number) {
    this.data[meetId] = structuredClone(data as Data);
    this.state[meetId] = syncedState(version, false);
  }
  async markSynced(meetId: string, version: number, uploaded: Data) {
    this.state[meetId] = syncedState(version, !sameJson(uploaded, this.getLocal(meetId).data));
  }
  edit(meetId: string, items: number[]) {
    this.data[meetId] = {items};
    this.state[meetId] = {...(this.state[meetId] ?? {serverVersion: 0}), dirty: true};
  }
}

/** In-memory meeting-service settings store with the server's version rules. */
class FakeApi {
  docs = new Map<string, MeetingSettings>();
  error?: HttpErrorResponse;
  puts: {version: number; data: unknown}[] = [];
  /** Called inside put, before storing (to simulate a local save while the request runs). */
  duringPut?: () => void;

  private fail<T>(): Observable<T> | undefined {
    return this.error ? throwError(() => this.error) : undefined;
  }
  list(meetId: string): Observable<MeetingSettingsInfo[]> {
    return this.fail() ?? of([...this.docs.values()].filter(d => d.meeting === meetId)
      .map(({kind, version, updated_at, updated_by}) => ({kind, version, updated_at, updated_by})));
  }
  get(meetId: string, kind: string): Observable<MeetingSettings | null> {
    return this.fail() ?? of(structuredClone(this.docs.get(meetId + '/' + kind) ?? null));
  }
  put(meetId: string, kind: string, version: number, data: unknown): Observable<MeetingSettings> {
    const failed = this.fail<MeetingSettings>();
    if (failed) return failed;
    this.puts.push({version, data: structuredClone(data)});
    this.duringPut?.();
    const current = this.docs.get(meetId + '/' + kind);
    if ((current?.version ?? 0) !== version) {
      return throwError(() => current ? new MeetingSettingsConflict(structuredClone(current)) : new HttpErrorResponse({status: 404}));
    }
    return of(this.store(meetId, kind, version + 1, data, 'me'));
  }
  store(meetId: string, kind: string, version: number, data: unknown, by: string): MeetingSettings {
    const doc = {_id: 'x', meeting: meetId, kind, version, data: structuredClone(data), updated_at: '2026-12-01T10:00:00Z', updated_by: by};
    this.docs.set(meetId + '/' + kind, doc);
    return structuredClone(doc);
  }
}

describe('MeetingSettingsSyncService', () => {
  let service: MeetingSettingsSyncService;
  let api: FakeApi;
  let kind: FakeKind;
  let authenticated: BehaviorSubject<boolean>;
  let meeting: BehaviorSubject<MeetingImpl>;

  const status = () => service.statusValue('fake');

  beforeEach(async () => {
    api = new FakeApi();
    kind = new FakeKind();
    authenticated = new BehaviorSubject(true);
    meeting = new BehaviorSubject({meet_id: 'M26'} as MeetingImpl);
    TestBed.configureTestingModule({
      providers: [
        {provide: MeetingSettingsService, useValue: api},
        {provide: AuthService, useValue: {isAuthenticated: authenticated.asObservable()}},
        {provide: OAuthService, useValue: {getIdentityClaims: () => ({sub: 'me'})}},
        {provide: CurrentMeetingService, useValue: {currentMeeting: meeting.asObservable(), get currentMeetingValue() { return meeting.value; }}},
        {provide: ElectronService, useValue: {isElectron: false}},
      ],
    });
    service = TestBed.inject(MeetingSettingsSyncService);
    service.register(kind);
    service.start();
    await service.syncNow(); // the first run, started by the meeting and login state
  });

  afterEach(() => TestBed.resetTestingModule());

  it('uploads local data the server does not have', async () => {
    kind.edit('M26', [1]);
    await service.syncNow();
    expect(api.puts).toEqual([{version: 0, data: {items: [1]}}]);
    expect(kind.state['M26']).toEqual(jasmine.objectContaining({serverVersion: 1, dirty: false}));
    expect(status()).toEqual(jasmine.objectContaining({status: 'synced', updatedByMe: true, pending: false}));

    kind.edit('M26', [1, 2]);
    await service.syncNow();
    expect(api.puts[1]).toEqual({version: 1, data: {items: [1, 2]}});
    expect(kind.state['M26'].serverVersion).toBe(2);
  });

  it('downloads newer server data when nothing changed here', async () => {
    api.store('M26', 'fake', 3, {items: [7]}, 'other');
    await service.syncNow();
    expect(kind.data['M26']).toEqual({items: [7]});
    expect(kind.state['M26']).toEqual(jasmine.objectContaining({serverVersion: 3, dirty: false}));
    expect(status()).toEqual(jasmine.objectContaining({status: 'synced', updatedByMe: false}));
    expect(api.puts.length).toBe(0);
  });

  it('reports a conflict and resolves it with the server version', async () => {
    kind.data['M26'] = {items: [1]};
    kind.state['M26'] = {serverVersion: 1, dirty: true};
    api.store('M26', 'fake', 2, {items: [9]}, 'other');
    await service.syncNow();
    expect(status().status).toBe('conflict');
    expect(status().server?.version).toBe(2);
    expect(kind.data['M26']).toEqual({items: [1]}); // nothing overwritten

    await service.resolveConflict('fake', 'server');
    expect(kind.data['M26']).toEqual({items: [9]});
    expect(kind.state['M26']).toEqual(jasmine.objectContaining({serverVersion: 2, dirty: false}));
    expect(status().status).toBe('synced');
  });

  it('resolves a conflict by keeping the local version', async () => {
    kind.data['M26'] = {items: [1]};
    kind.state['M26'] = {serverVersion: 1, dirty: true};
    api.store('M26', 'fake', 2, {items: [9]}, 'other');
    await service.syncNow();
    await service.resolveConflict('fake', 'mine');
    expect(api.puts).toEqual([{version: 2, data: {items: [1]}}]);
    expect(api.docs.get('M26/fake')!.version).toBe(3);
    expect(status().status).toBe('synced');
  });

  it('turns a rejected upload into a conflict, unless the server has the same data', async () => {
    kind.edit('M26', [5]);
    kind.state['M26'] = {serverVersion: 1, dirty: true};
    api.store('M26', 'fake', 1, {items: []}, 'other');
    api.duringPut = () => api.store('M26', 'fake', 2, {items: [5]}, 'other'); // someone saved the same meanwhile
    await service.syncNow();
    expect(status().status).toBe('synced');
    expect(kind.state['M26']).toEqual(jasmine.objectContaining({serverVersion: 2, dirty: false}));
  });

  it('keeps local changes made during an upload dirty and uploads them next', async () => {
    kind.edit('M26', [1]);
    api.duringPut = () => {
      api.duringPut = undefined;
      kind.edit('M26', [1, 2]);
    };
    await service.syncNow();
    expect(kind.state['M26']).toEqual(jasmine.objectContaining({serverVersion: 1, dirty: true}));
    await service.syncNow();
    expect(api.docs.get('M26/fake')!.data).toEqual({items: [1, 2]});
    expect(kind.state['M26'].dirty).toBeFalse();
  });

  it('sends prepared data, keeps comparing the local data, and reports the warnings', async () => {
    const prepared = kind as FakeKind & {prepareUpload: SyncableKind<Data>['prepareUpload']};
    prepared.prepareUpload = async (_m, data) => ({data: {items: data.items.map(i => i * 10)}, warnings: ['big.png: not embedded']});
    kind.edit('M26', [1]);
    await service.syncNow();
    expect(api.puts).toEqual([{version: 0, data: {items: [10]}}]);
    expect(kind.state['M26'].dirty).toBeFalse(); // compared with the local data, not the prepared one
    expect(status().warnings).toEqual(['big.png: not embedded']);
    await service.syncNow(); // nothing to do: the warnings stay visible
    expect(api.puts.length).toBe(1);
    expect(status().warnings).toEqual(['big.png: not embedded']);
  });

  it('stays local-only when not logged in', async () => {
    authenticated.next(false);
    kind.edit('M26', [1]);
    await service.syncNow();
    expect(api.puts.length).toBe(0);
    expect(status()).toEqual(jasmine.objectContaining({status: 'local-only', pending: true}));
  });

  it('stops after 403 until the meeting changes', async () => {
    api.error = new HttpErrorResponse({status: 403});
    kind.edit('M26', [1]);
    await service.syncNow();
    expect(status().status).toBe('local-only');

    api.error = undefined;
    await service.syncNow();
    expect(api.puts.length).toBe(0); // no retry for the same meeting

    meeting.next({meet_id: 'M27'} as MeetingImpl);
    meeting.next({meet_id: 'M26'} as MeetingImpl);
    await service.syncNow();
    expect(api.puts.length).toBe(1);
  });

  it('reports offline and keeps the changes', async () => {
    api.error = new HttpErrorResponse({status: 0});
    kind.edit('M26', [1]);
    await service.syncNow();
    expect(status()).toEqual(jasmine.objectContaining({status: 'offline', pending: true}));
    expect(kind.state['M26'].dirty).toBeTrue();

    api.error = undefined;
    await service.syncNow();
    expect(status().status).toBe('synced');
  });
});
