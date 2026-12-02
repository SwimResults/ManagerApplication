import {DestroyRef, inject, Injectable, NgZone} from '@angular/core';
import {HttpErrorResponse} from '@angular/common/http';
import {BehaviorSubject, debounceTime, distinctUntilChanged, firstValueFrom, interval, map, merge, Observable, Subscription} from 'rxjs';
import {OAuthService} from 'angular-oauth2-oidc';
import {MeetingSettings, MeetingSettingsConflict, MeetingSettingsInfo, MeetingSettingsService} from '@swimresults/angular';
import {AuthService} from '../service/auth.service';
import {CurrentMeetingService} from '../service/current-meeting.service';
import {ElectronService} from '../service/electron.service';
import {isDisplayWindow} from '../../display/service/display-data.service';
import {decide, SyncState} from './settings-sync.functions';

/**
 * A kind of meeting settings kept locally and synced with meeting-service (`/meeting/meet/{id}/settings/{kind}`).
 * Implemented by the service that owns the local data (e.g. LineupRulesService).
 */
export interface SyncableKind<T = unknown> {
  readonly kind: string;
  /** Resolves once the local data is loaded. */
  whenLoaded(): Promise<void>;
  /** Emits a meet_id after each local change of that meeting's data. */
  readonly localChanges: Observable<string>;
  /** The meeting's local data as uploaded, whether there is any (e.g. at least one rule), and its sync state. */
  getLocal(meetId: string): {data: T; hasData: boolean; state?: SyncState};
  /** Whether server data equals the local data (then a conflict is none). */
  sameAsLocal(meetId: string, data: unknown): boolean;
  /** Replaces the meeting's local data with the server's (throws if the data is invalid). */
  applyServer(meetId: string, data: unknown, version: number): Promise<void>;
  /** Records a successful upload of `uploaded` as `version`; stays dirty if the local data changed meanwhile. */
  markSynced(meetId: string, version: number, uploaded: T): Promise<void>;
  /** Optional: turns local data into what is sent (e.g. embeds local images); warnings appear in the status. */
  prepareUpload?(meetId: string, data: T): Promise<{data: unknown; warnings: string[]}>;
}

/**
 * synced: local = server. syncing: request running. local-only: not logged in or no access to the meeting.
 * offline: server not reachable. conflict: changed here and on the server. error: other failure (see `message`).
 */
export type SyncStatus = 'synced' | 'syncing' | 'local-only' | 'offline' | 'conflict' | 'error';

export interface KindSyncStatus {
  status: SyncStatus;
  meeting?: string;
  /** Last change on the server. */
  updatedAt?: string;
  /** The last change on the server was made with this account. */
  updatedByMe?: boolean;
  lastSyncedAt?: string;
  /** Unsynced local changes. */
  pending?: boolean;
  /** Server document of a conflict. */
  server?: MeetingSettings;
  message?: string;
  /** Warnings of the last upload (e.g. images not embedded). */
  warnings?: string[];
}

export const SETTINGS_POLL_MS = 60_000;
const LOCAL_CHANGE_DEBOUNCE_MS = 500;

/**
 * Keeps the registered kinds of the current meeting in sync with the server (main window only; display windows
 * read the local files). Triggers: meeting change, login, `syncNow()` (pages call it when they open), every 60 s,
 * and after each local change. Not logged in or no access → "local-only" until login or meeting change.
 */
@Injectable({
  providedIn: 'root'
})
export class MeetingSettingsSyncService {
  private api = inject(MeetingSettingsService);
  private auth = inject(AuthService);
  private oauth = inject(OAuthService);
  private currentMeeting = inject(CurrentMeetingService);
  private electron = inject(ElectronService);
  private ngZone = inject(NgZone);

  private kinds = new Map<string, SyncableKind>();
  private statuses = new Map<string, BehaviorSubject<KindSyncStatus>>();
  private subscriptions = new Subscription();
  private started = false;
  private authenticated = false;
  /** Meeting for which the server answered 401/403; no retries until login or meeting change. */
  private blockedMeeting?: string;
  private running?: Promise<void>;
  private rerun = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.subscriptions.unsubscribe());
  }

  register(kind: SyncableKind<any>): void {
    this.kinds.set(kind.kind, kind);
    this.subject(kind.kind);
    if (this.started) this.subscriptions.add(kind.localChanges.pipe(debounceTime(LOCAL_CHANGE_DEBOUNCE_MS))
      .subscribe(() => void this.syncNow()));
  }

  status(kind: string): Observable<KindSyncStatus> {
    return this.subject(kind).asObservable();
  }

  statusValue(kind: string): KindSyncStatus {
    return this.subject(kind).value;
  }

  start(): void {
    if (this.started || (this.electron.isElectron && isDisplayWindow())) return;
    this.started = true;

    const meeting = this.currentMeeting.currentMeeting.pipe(map(m => m?.meet_id ?? ''), distinctUntilChanged());
    const auth = this.auth.isAuthenticated.pipe(distinctUntilChanged());
    this.subscriptions.add(auth.subscribe(a => {
      this.authenticated = a;
      this.blockedMeeting = undefined;
    }));
    this.subscriptions.add(meeting.subscribe(() => this.blockedMeeting = undefined));

    const localChanges = merge(...[...this.kinds.values()].map(k => k.localChanges)).pipe(debounceTime(LOCAL_CHANGE_DEBOUNCE_MS));
    this.subscriptions.add(merge(meeting, auth, localChanges).subscribe(() => void this.syncNow()));
    this.ngZone.runOutsideAngular(() => {
      this.subscriptions.add(interval(SETTINGS_POLL_MS).subscribe(() => this.ngZone.run(() => void this.syncNow())));
    });
  }

  /** Syncs all kinds of the current meeting now (a running sync is followed by one more run). */
  syncNow(): Promise<void> {
    if (this.running) {
      this.rerun = true;
      return this.running;
    }
    this.running = this.runLoop().finally(() => this.running = undefined);
    return this.running;
  }

  /** Resolves a conflict: take the server's data, or overwrite the server with the local data. */
  async resolveConflict(kindName: string, keep: 'server' | 'mine'): Promise<void> {
    const kind = this.kinds.get(kindName);
    const current = this.subject(kindName).value;
    const meetId = current.meeting;
    if (!kind || current.status !== 'conflict' || !current.server || meetId !== this.meetId()) return;
    const server = current.server;
    this.setStatus(kindName, {...current, status: 'syncing'});
    try {
      if (keep === 'server') {
        await kind.applyServer(meetId, server.data, server.version);
        this.setSynced(kindName, meetId, server);
      } else {
        await this.upload(kind, meetId, server.version);
      }
    } catch (error) {
      await this.handleError(kind, meetId, error);
    }
  }

  private async runLoop(): Promise<void> {
    do {
      this.rerun = false;
      await this.run();
    } while (this.rerun);
  }

  private async run(): Promise<void> {
    const meetId = this.meetId();
    const kinds = [...this.kinds.values()];
    if (!kinds.length) return;
    await Promise.all(kinds.map(k => k.whenLoaded()));

    if (!meetId || !this.authenticated || this.blockedMeeting === meetId) {
      for (const kind of kinds) this.setLocalOnly(kind, meetId);
      return;
    }

    let infos: MeetingSettingsInfo[];
    try {
      infos = await firstValueFrom(this.api.list(meetId));
    } catch (error) {
      for (const kind of kinds) await this.handleError(kind, meetId, error);
      return;
    }
    if (meetId !== this.meetId()) return; // meeting changed meanwhile; that change triggers a new run

    for (const kind of kinds) {
      try {
        await this.syncKind(kind, meetId, infos.find(i => i.kind === kind.kind));
      } catch (error) {
        await this.handleError(kind, meetId, error);
        if (this.blockedMeeting === meetId) break;
      }
    }
  }

  private async syncKind(kind: SyncableKind, meetId: string, info: MeetingSettingsInfo | undefined): Promise<void> {
    const local = kind.getLocal(meetId);
    const action = decide(local.state, local.hasData, info?.version);
    const previous = this.subject(kind.kind).value;

    switch (action) {
      case 'nothing':
        if (!info && (local.state?.serverVersion ?? 0) > 0) {
          await kind.markSynced(meetId, 0, local.data); // deleted on the server, nothing here
        }
        this.setStatus(kind.kind, {
          status: 'synced', meeting: meetId, lastSyncedAt: local.state?.lastSyncedAt ?? previous.lastSyncedAt,
          pending: false, warnings: previous.meeting === meetId ? previous.warnings : undefined, ...this.serverInfo(info),
        });
        return;
      case 'upload':
        this.setStatus(kind.kind, {...previous, status: 'syncing', meeting: meetId});
        await this.upload(kind, meetId, info?.version ?? 0);
        return;
      case 'download':
      case 'conflict': {
        if (previous.status !== 'conflict') this.setStatus(kind.kind, {...previous, status: 'syncing', meeting: meetId});
        const server = await firstValueFrom(this.api.get(meetId, kind.kind));
        if (!server) return; // deleted meanwhile; the next run uploads
        await this.downloadOrConflict(kind, meetId, server);
      }
    }
  }

  /** Applies the server's data unless there are local changes that differ from it (then: conflict). */
  private async downloadOrConflict(kind: SyncableKind, meetId: string, server: MeetingSettings): Promise<void> {
    if (kind.sameAsLocal(meetId, server.data)) {
      await kind.markSynced(meetId, server.version, kind.getLocal(meetId).data);
      this.setSynced(kind.kind, meetId, server);
      return;
    }
    const local = kind.getLocal(meetId); // again: the user may have saved while the request ran
    if (local.state ? local.state.dirty : local.hasData) {
      this.setStatus(kind.kind, {status: 'conflict', meeting: meetId, server, pending: true, ...this.serverInfo(server)});
      return;
    }
    await kind.applyServer(meetId, server.data, server.version);
    this.setSynced(kind.kind, meetId, server);
  }

  private async upload(kind: SyncableKind, meetId: string, version: number): Promise<void> {
    const data = kind.getLocal(meetId).data;
    const prepared = kind.prepareUpload ? await kind.prepareUpload(meetId, data) : {data, warnings: []};
    try {
      const stored = await firstValueFrom(this.api.put(meetId, kind.kind, version, prepared.data));
      await kind.markSynced(meetId, stored.version, data);
      this.setSynced(kind.kind, meetId, stored, prepared.warnings);
    } catch (error) {
      if (!(error instanceof MeetingSettingsConflict)) throw error;
      await this.downloadOrConflict(kind, meetId, error.current);
    }
  }

  private async handleError(kind: SyncableKind, meetId: string, error: unknown): Promise<void> {
    const status = error instanceof HttpErrorResponse ? error.status : undefined;
    if (status === 401 || status === 403) {
      this.blockedMeeting = meetId;
      this.setLocalOnly(kind, meetId);
      return;
    }
    const pending = this.pending(kind, meetId);
    if (status === 0) {
      this.setStatus(kind.kind, {status: 'offline', meeting: meetId, pending});
      return;
    }
    console.warn(`[MeetingSettingsSyncService] ${kind.kind} of ${meetId}:`, error);
    const message = error instanceof HttpErrorResponse
      ? `${error.status}: ${error.error?.message ?? error.error?.error ?? error.message}`
      : error instanceof Error ? error.message : String(error);
    this.setStatus(kind.kind, {status: 'error', meeting: meetId, pending, message});
  }

  private setLocalOnly(kind: SyncableKind, meetId: string): void {
    this.setStatus(kind.kind, {status: 'local-only', meeting: meetId || undefined, pending: meetId ? this.pending(kind, meetId) : false});
  }

  private setSynced(kindName: string, meetId: string, server: MeetingSettings, warnings?: string[]): void {
    const kind = this.kinds.get(kindName)!;
    const local = kind.getLocal(meetId);
    this.setStatus(kindName, {
      status: 'synced', meeting: meetId, lastSyncedAt: local.state?.lastSyncedAt, pending: !!local.state?.dirty,
      warnings: warnings?.length ? warnings : undefined, ...this.serverInfo(server),
    });
  }

  private serverInfo(info?: {updated_at: string; updated_by: string}): Partial<KindSyncStatus> {
    if (!info) return {};
    const me = (this.oauth.getIdentityClaims() as {sub?: string} | null)?.sub;
    return {updatedAt: info.updated_at, updatedByMe: !!me && info.updated_by === me};
  }

  private pending(kind: SyncableKind, meetId: string): boolean {
    const local = kind.getLocal(meetId);
    return local.state ? local.state.dirty : local.hasData;
  }

  private meetId(): string {
    return this.currentMeeting.currentMeetingValue?.meet_id ?? '';
  }

  private setStatus(kind: string, status: KindSyncStatus): void {
    this.ngZone.run(() => this.subject(kind).next(status));
  }

  private subject(kind: string): BehaviorSubject<KindSyncStatus> {
    let subject = this.statuses.get(kind);
    if (!subject) {
      subject = new BehaviorSubject<KindSyncStatus>({status: 'local-only'});
      this.statuses.set(kind, subject);
    }
    return subject;
  }
}
