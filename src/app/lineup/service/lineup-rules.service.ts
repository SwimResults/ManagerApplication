import {inject, Injectable, NgZone} from '@angular/core';
import {BehaviorSubject, map, Observable} from 'rxjs';
import {ElectronService} from '../../core/service/electron.service';
import {LineupRule} from '../model/lineup-rule';
import {createRulesFile, parseRulesFile} from '../functions/lineup-rule.functions';

export const LINEUP_RULES_STORAGE_KEY = 'lineupRules';

/**
 * Start list rules in every window. Electron: persisted by main.js in lineup-rules.json; a save notifies the other
 * windows (lineup-rules:changed), which re-read the file. Browser: localStorage.
 */
@Injectable({
  providedIn: 'root'
})
export class LineupRulesService {
  private electron = inject(ElectronService);
  private ngZone = inject(NgZone);

  private rulesSubject = new BehaviorSubject<LineupRule[]>([]);
  rules = this.rulesSubject.asObservable();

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
    if (raw) {
      const parsed = parseRulesFile(raw);
      if (parsed.file) rules = parsed.file.rules;
      else console.warn('[LineupRulesService] Stored rules ignored:', parsed.error);
      if (parsed.warnings.length) console.warn('[LineupRulesService] Rule warnings:', parsed.warnings);
    }
    this.ngZone.run(() => this.rulesSubject.next(rules));
  }

  /** Adds or replaces a rule (by id) and persists all rules. */
  async saveRule(rule: LineupRule): Promise<boolean> {
    const rules = [...this.rulesValue];
    const index = rules.findIndex(r => r.id === rule.id);
    if (index >= 0) rules[index] = rule;
    else rules.push(rule);
    return this.persist(rules);
  }

  async deleteRule(id: string): Promise<boolean> {
    return this.persist(this.rulesValue.filter(r => r.id !== id));
  }

  newRuleId(): string {
    return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  }

  private async persist(rules: LineupRule[]): Promise<boolean> {
    const file = createRulesFile(JSON.parse(JSON.stringify(rules)));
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
