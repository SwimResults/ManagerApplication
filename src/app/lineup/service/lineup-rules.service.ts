import {inject, Injectable, NgZone} from '@angular/core';
import {BehaviorSubject, map, Observable, Subject} from 'rxjs';
import {ElectronService} from '../../core/service/electron.service';
import {LineupRule, LineupRulesFile} from '../model/lineup-rule';
import {createRulesFile, parseRulesFile} from '../functions/lineup-rule.functions';
import {sameJson, syncedState, SyncState} from '../../core/settings-sync/settings-sync.functions';
import {SyncableKind} from '../../core/settings-sync/meeting-settings-sync.service';

export const LINEUP_RULES_STORAGE_KEY = 'lineupRules';
export const LINEUP_RULES_KIND = 'lineup-rules';

/**
 * Start list rules in every window. Electron: persisted by main.js in lineup-rules.json; a save notifies the other
 * windows (lineup-rules:changed), which re-read the file. Browser: localStorage.
 *
 * Also the sync kind `lineup-rules` (MeetingSettingsSyncService): the server stores each meeting's rules as
 * `{format, version, rules}`; the local file keeps all meetings plus `sync` (state per meeting).
 */
@Injectable({
  providedIn: 'root'
})
export class LineupRulesService implements SyncableKind<LineupRulesFile> {
  private electron = inject(ElectronService);
  private ngZone = inject(NgZone);

  readonly kind = LINEUP_RULES_KIND;

  private rulesSubject = new BehaviorSubject<LineupRule[]>([]);
  rules = this.rulesSubject.asObservable();
  private sync: Record<string, SyncState> = {};

  private localChangesSubject = new Subject<string>();
  readonly localChanges = this.localChangesSubject.asObservable();

  private loaded: Promise<void>;

  get rulesValue(): LineupRule[] {
    return this.rulesSubject.value;
  }

  constructor() {
    this.ipc()?.on('lineup-rules:changed', () => void this.load());
    this.loaded = this.load();
  }

  whenLoaded(): Promise<void> {
    return this.loaded;
  }

  /** Rules of a meeting, optionally only those for one target event. */
  rulesFor(meeting: string, event?: number): Observable<LineupRule[]> {
    return this.rules.pipe(map(rules => rules.filter(r => r.meeting === meeting && (event === undefined || r.target.event === event))));
  }

  async load(): Promise<void> {
    let raw: unknown = null;
    try {
      const ipc = this.ipc();
      if (ipc) raw = await ipc.invoke('lineup-rules:get');
      else {
        const text = window.localStorage.getItem(LINEUP_RULES_STORAGE_KEY);
        raw = text ? JSON.parse(text) : null;
      }
    } catch (error) {
      console.warn('[LineupRulesService] Reading the start list rules failed:', error);
    }
    let rules: LineupRule[] = [];
    let sync: Record<string, SyncState> = {};
    if (raw) {
      const parsed = parseRulesFile(raw);
      if (parsed.file) {
        rules = parsed.file.rules;
        sync = parsed.file.sync ?? {};
      } else console.warn('[LineupRulesService] Stored rules ignored:', parsed.error);
      if (parsed.warnings.length) console.warn('[LineupRulesService] Rule warnings:', parsed.warnings);
    }
    this.sync = sync;
    this.ngZone.run(() => this.rulesSubject.next(rules));
  }

  /** Adds or replaces a rule (by id) and persists all rules. */
  async saveRule(rule: LineupRule): Promise<boolean> {
    const rules = [...this.rulesValue];
    const index = rules.findIndex(r => r.id === rule.id);
    const meetings = new Set([rule.meeting]);
    if (index >= 0) {
      meetings.add(rules[index].meeting);
      rules[index] = rule;
    } else rules.push(rule);
    return this.persistChange(rules, meetings);
  }

  async deleteRule(id: string): Promise<boolean> {
    const rule = this.rulesValue.find(r => r.id === id);
    if (!rule) return true;
    return this.persistChange(this.rulesValue.filter(r => r.id !== id), new Set([rule.meeting]));
  }

  newRuleId(): string {
    return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  }

  // --- SyncableKind ------------------------------------------------------------------------------------

  getLocal(meetId: string): {data: LineupRulesFile; hasData: boolean; state?: SyncState} {
    const rules = this.rulesValue.filter(r => r.meeting === meetId);
    return {data: createRulesFile(JSON.parse(JSON.stringify(rules))), hasData: rules.length > 0, state: this.sync[meetId]};
  }

  sameAsLocal(meetId: string, data: unknown): boolean {
    const server = this.parseServer(meetId, data);
    return !!server && sameJson(server, this.getLocal(meetId).data.rules);
  }

  async applyServer(meetId: string, data: unknown, version: number): Promise<void> {
    const server = this.parseServer(meetId, data);
    if (!server) throw new Error('the server has no valid start list rules');
    const rules = [...this.rulesValue.filter(r => r.meeting !== meetId), ...server];
    this.sync = {...this.sync, [meetId]: syncedState(version, false)};
    if (!await this.persist(rules)) throw new Error('saving the start list rules failed');
  }

  async markSynced(meetId: string, version: number, uploaded: LineupRulesFile): Promise<void> {
    const stillDirty = !sameJson(uploaded.rules, this.getLocal(meetId).data.rules);
    this.sync = {...this.sync, [meetId]: syncedState(version, stillDirty)};
    await this.persist(this.rulesValue);
  }

  /** Rules of server data, all moved to the meeting (null if the data is no rules file). */
  private parseServer(meetId: string, data: unknown): LineupRule[] | null {
    const parsed = parseRulesFile(data);
    if (!parsed.file) {
      console.warn('[LineupRulesService] Server rules ignored:', parsed.error);
      return null;
    }
    return parsed.file.rules.map(r => ({...r, meeting: meetId}));
  }

  // --- storage -----------------------------------------------------------------------------------------

  private async persistChange(rules: LineupRule[], meetings: Set<string>): Promise<boolean> {
    const sync = {...this.sync};
    for (const meeting of meetings) sync[meeting] = {...(sync[meeting] ?? {serverVersion: 0}), dirty: true};
    this.sync = sync;
    const ok = await this.persist(rules);
    for (const meeting of meetings) this.localChangesSubject.next(meeting);
    return ok;
  }

  private async persist(rules: LineupRule[]): Promise<boolean> {
    const file: LineupRulesFile = {...createRulesFile(JSON.parse(JSON.stringify(rules))), sync: this.sync};
    this.rulesSubject.next(file.rules);
    try {
      const ipc = this.ipc();
      if (ipc) {
        const response = await ipc.invoke('lineup-rules:set', file);
        return !!response?.success;
      }
      window.localStorage.setItem(LINEUP_RULES_STORAGE_KEY, JSON.stringify(file));
      return true;
    } catch (error) {
      console.error('[LineupRulesService] Saving the start list rules failed:', error);
      return false;
    }
  }

  private ipc() {
    return this.electron.isElectron && this.electron.ipcRenderer ? this.electron.ipcRenderer : null;
  }
}
