import {DestroyRef, inject, Injectable, NgZone} from '@angular/core';
import {BehaviorSubject, distinctUntilChanged, map, Subject} from 'rxjs';
import {ElectronService} from '../../core/service/electron.service';
import {CurrentMeetingService} from '../../core/service/current-meeting.service';
import {SyncableKind} from '../../core/settings-sync/meeting-settings-sync.service';
import {sameJson, syncedState, SyncState} from '../../core/settings-sync/settings-sync.functions';
import {DisplayConfig, DisplayProfile, StoredProfile} from '../model/display-profile';
import {DEFAULT_PRESET_ID, isPresetId} from '../model/display-presets';
import {
  allProfiles, createDefaultDisplayConfig, createExportEnvelope, duplicateProfile, findProfile, importProfiles,
  ImportResult, resolveProfile, ResolveOptions, uniqueName, validateDisplayConfig
} from '../functions/display-config.functions';
import {
  applyEffectiveConfig, createDefaultStore, DisplayStore, DisplaySyncData, effectiveConfig, localSetFor,
  offerUnassignedExport, parseDisplayStore, parseProfileSet, syncDataOf
} from '../functions/display-store.functions';
import {isDisplayWindow} from './display-data.service';

export const DISPLAY_CONFIG_STORAGE_KEY = 'displayConfig';
export const DISPLAY_SETTINGS_KIND = 'display';
/** Last used profile per meeting on this PC (localStorage): {<meet_id or ''>: profileId}. */
export const DISPLAY_LAST_PROFILE_KEY = 'displayLastProfile';

export interface DisplayExportResult {
  canceled: boolean;
  filePath?: string;
  error?: string;
  warnings?: string[];
}

/**
 * Display configuration in every window. Electron: persisted by main.js in display-config.json; a save notifies the
 * other windows (display:config-changed), which re-read it. Browser: localStorage.
 *
 * The file holds a profile set per meeting (DisplayStore, docs/display.md "Storage"); `config`/`configValue` are the
 * *effective* config: the current meeting's profiles, default profile and name source plus this PC's windows. The main
 * window writes the selected meeting into the file (`followCurrentMeeting`), so display windows show the same set.
 * Profile sets are synced with the server as settings kind `display` (this service is the SyncableKind).
 * Everything read is validated and migrated; presets are built in and read-only.
 */
@Injectable({
  providedIn: 'root'
})
export class DisplayConfigService implements SyncableKind<DisplaySyncData> {
  private electron = inject(ElectronService);
  private ngZone = inject(NgZone);
  private currentMeeting = inject(CurrentMeetingService);
  private destroyRef = inject(DestroyRef);

  readonly kind = DISPLAY_SETTINGS_KIND;

  private store: DisplayStore = createDefaultStore();
  private configSubject = new BehaviorSubject<DisplayConfig>(effectiveConfig(this.store));
  config = this.configSubject.asObservable();

  private oldProfilesSubject = new BehaviorSubject<boolean>(false);
  /** The profiles from before per-meeting profiles are still there and the meeting has its own: offer an export. */
  oldProfilesOffered = this.oldProfilesSubject.asObservable();

  private localChangesSubject = new Subject<string>();
  readonly localChanges = this.localChangesSubject.asObservable();

  /** Warnings of the last load (unknown keys, invalid values that were dropped). */
  loadWarnings: string[] = [];

  private loaded: Promise<void>;
  private following = false;

  get configValue(): DisplayConfig {
    return this.configSubject.value;
  }

  /** meet_id whose profiles are shown (the last one selected in the main window). */
  get meetingValue(): string | undefined {
    return this.store.currentMeeting;
  }

  constructor() {
    this.ipc()?.on('display:config-changed', () => void this.load());
    this.loaded = this.load();
  }

  /** Resolves once the stored config has been read. */
  whenLoaded(): Promise<void> {
    return this.loaded;
  }

  /** Main window: show the selected meeting's profiles, here and (through the file) in the display windows. */
  followCurrentMeeting(): void {
    if (this.following || (this.electron.isElectron && isDisplayWindow())) return;
    this.following = true;
    const subscription = this.currentMeeting.currentMeeting
      .pipe(map(m => m?.meet_id ?? ''), distinctUntilChanged())
      .subscribe(meetId => void this.selectMeeting(meetId));
    this.destroyRef.onDestroy(() => subscription.unsubscribe());
  }

  private async selectMeeting(meetId: string): Promise<void> {
    await this.loaded;
    if (!meetId || meetId === this.store.currentMeeting) return;
    await this.persistStore({...structuredClone(this.store), currentMeeting: meetId});
  }

  async load(): Promise<void> {
    let raw: unknown = null;
    try {
      const ipc = this.ipc();
      if (ipc) {
        raw = await ipc.invoke('display:get-config');
      } else {
        const text = window.localStorage.getItem(DISPLAY_CONFIG_STORAGE_KEY);
        raw = text ? JSON.parse(text) : null;
      }
    } catch (error) {
      console.warn('[DisplayConfigService] Reading the display config failed:', error);
    }

    let store = createDefaultStore();
    this.loadWarnings = [];
    if (raw) {
      const result = parseDisplayStore(raw);
      if (result.store) store = result.store;
      else console.warn('[DisplayConfigService] Stored display config ignored:', result.error);
      this.loadWarnings = result.warnings;
      if (result.warnings.length) console.warn('[DisplayConfigService] Display config warnings:', result.warnings);
    }
    this.ngZone.run(() => this.setStore(store));
  }

  /**
   * Validates, applies locally and persists an effective config (the profile set goes to the current meeting, the
   * windows to this PC). Returns false if the config is invalid or could not be written.
   */
  async save(config: DisplayConfig): Promise<boolean> {
    const result = validateDisplayConfig(JSON.parse(JSON.stringify(config)));
    if (!result.config) {
      console.error('[DisplayConfigService] Not saving an invalid config:', result.error);
      return false;
    }
    const {store, setChanged} = applyEffectiveConfig(this.store, result.config);
    const meetId = store.currentMeeting;
    if (setChanged && meetId) store.sync[meetId] = {...(store.sync[meetId] ?? {serverVersion: 0}), dirty: true};
    const ok = await this.persistStore(store);
    if (setChanged && meetId) this.localChangesSubject.next(meetId);
    return ok;
  }

  // --- last used profile (per PC and meeting) ---------------------------------------------------------------

  /** The profile last selected or opened for the current meeting on this PC, if it still exists. */
  lastProfileId(): string | undefined {
    const id = this.readLastProfiles()[this.store.currentMeeting ?? ''];
    return id && findProfile(this.configValue, id) ? id : undefined;
  }

  /** Remembers a profile as the last used one of the current meeting (dropdowns, opened windows). */
  rememberProfile(id: string): void {
    const last = this.readLastProfiles();
    last[this.store.currentMeeting ?? ''] = id;
    try {
      window.localStorage.setItem(DISPLAY_LAST_PROFILE_KEY, JSON.stringify(last));
    } catch (error) {
      console.warn('[DisplayConfigService] Remembering the profile failed:', error);
    }
  }

  private readLastProfiles(): Record<string, string> {
    try {
      const value = JSON.parse(window.localStorage.getItem(DISPLAY_LAST_PROFILE_KEY) ?? '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
      return {};
    }
  }

  // --- profiles ---------------------------------------------------------------------------------------------

  /** Presets and user profiles (stored form). */
  profiles(): StoredProfile[] {
    return allProfiles(this.configValue);
  }

  /** Complete profile for an id; unknown ids fall back to the default profile. */
  resolve(id: string | undefined, options: ResolveOptions = {}): DisplayProfile {
    const config = this.configValue;
    const profile = findProfile(config, id) ?? findProfile(config, config.defaultProfileId) ?? findProfile(config, DEFAULT_PRESET_ID)!;
    return resolveProfile(profile, options);
  }

  /** Adds or replaces a user profile. Presets cannot be changed. */
  async saveProfile(profile: StoredProfile): Promise<boolean> {
    if (isPresetId(profile.id)) return false;
    const config = structuredClone(this.configValue);
    const index = config.profiles.findIndex(p => p.id === profile.id);
    if (index >= 0) config.profiles[index] = profile;
    else config.profiles.push(profile);
    return this.save(config);
  }

  async duplicate(id: string, name?: string): Promise<StoredProfile | undefined> {
    const source = findProfile(this.configValue, id);
    if (!source) return undefined;
    const names = this.profiles().map(p => p.name);
    const copy = duplicateProfile(source, uniqueName(name ?? source.name, names));
    return await this.saveProfile(copy) ? copy : undefined;
  }

  async rename(id: string, name: string): Promise<boolean> {
    const profile = findProfile(this.configValue, id);
    if (!profile || isPresetId(id) || !name.trim()) return false;
    return this.saveProfile({...profile, name: name.trim()});
  }

  /** Deletes a user profile; the default falls back to the default preset if it was this one. */
  async deleteProfile(id: string): Promise<boolean> {
    if (isPresetId(id)) return false;
    const config = structuredClone(this.configValue);
    config.profiles = config.profiles.filter(p => p.id !== id);
    if (config.defaultProfileId === id) config.defaultProfileId = DEFAULT_PRESET_ID;
    config.windows = config.windows.filter(w => w.profileId !== id);
    return this.save(config);
  }

  async setDefault(id: string): Promise<boolean> {
    if (!findProfile(this.configValue, id)) return false;
    return this.save({...structuredClone(this.configValue), defaultProfileId: id});
  }

  // --- export / import --------------------------------------------------------------------------------------

  /** Saves the given profiles (all user profiles if none) as a .srdisplay file. */
  async exportProfiles(profileIds?: string[], defaultName = 'anzeige'): Promise<DisplayExportResult> {
    return this.writeExport(createExportEnvelope(this.configValue, profileIds), defaultName);
  }

  private async writeExport(envelope: ReturnType<typeof createExportEnvelope>, defaultName: string): Promise<DisplayExportResult> {
    const ipc = this.ipc();
    if (ipc) {
      try {
        return await ipc.invoke('display:export', {envelope, defaultName});
      } catch (error) {
        return {canceled: false, error: String(error)};
      }
    }
    const blob = new Blob([JSON.stringify(envelope, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${defaultName}.srdisplay`;
    link.click();
    URL.revokeObjectURL(url);
    return {canceled: false};
  }

  /** Electron: picks a .srdisplay file and imports its profiles. */
  async importFromFile(): Promise<ImportResult & {canceled?: boolean}> {
    const ipc = this.ipc();
    if (!ipc) return {added: [], warnings: [], error: 'not available in the browser, use importText'};
    const response = await ipc.invoke('display:import');
    if (response?.canceled) return {added: [], warnings: [], canceled: true};
    if (response?.error) return {added: [], warnings: [], error: response.error};
    return this.importContent(response?.content);
  }

  /** Imports the content of a .srdisplay file (e.g. from a browser file input). */
  async importText(text: string): Promise<ImportResult> {
    try {
      return await this.importContent(JSON.parse(text));
    } catch {
      return {added: [], warnings: [], error: 'not a valid JSON file'};
    }
  }

  private async importContent(content: unknown): Promise<ImportResult> {
    const result = importProfiles(this.configValue, content);
    if (!result.config) return result;
    if (!await this.save(result.config)) return {...result, config: undefined, error: 'saving failed'};
    return result;
  }

  /** Exports the profiles from before per-meeting profiles; once saved, they are removed from this PC. */
  async exportOldProfiles(): Promise<DisplayExportResult> {
    const old = this.store.unassigned;
    if (!old?.profiles.length) return {canceled: false, error: 'no old profiles'};
    const envelope = createExportEnvelope({...this.configValue, ...old}, old.profiles.map(p => p.id));
    const result = await this.writeExport(envelope, 'anzeige-alte-profile');
    if (!result.canceled && !result.error) {
      const store = structuredClone(this.store);
      delete store.unassigned;
      await this.persistStore(store);
    }
    return result;
  }

  // --- SyncableKind `display` -------------------------------------------------------------------------------

  getLocal(meetId: string): {data: DisplaySyncData; hasData: boolean; state?: SyncState} {
    const local = localSetFor(this.store, meetId);
    const data = syncDataOf(local.set ?? {profiles: [], defaultProfileId: DEFAULT_PRESET_ID, nameSource: 'timingFirst'});
    // The old profiles count as "nothing synced yet": uploaded if the server has none, else the server wins.
    const state = this.store.sync[meetId] ?? (local.adopted ? {serverVersion: 0, dirty: false} : undefined);
    return {data, hasData: !!local.set, state};
  }

  sameAsLocal(meetId: string, data: unknown): boolean {
    const server = parseProfileSet(data, 'server', []);
    return !!server && sameJson(syncDataOf(server), this.getLocal(meetId).data);
  }

  async applyServer(meetId: string, data: unknown, version: number): Promise<void> {
    const warnings: string[] = [];
    const server = parseProfileSet(data, 'server', warnings);
    if (!server) throw new Error('the server has no valid display profiles');
    if (warnings.length) console.warn('[DisplayConfigService] Server profile warnings:', warnings);
    const store = structuredClone(this.store);
    store.meetings[meetId] = server;
    store.sync[meetId] = syncedState(version, false);
    if (!await this.persistStore(store)) throw new Error('saving the display config failed');
  }

  async markSynced(meetId: string, version: number, uploaded: DisplaySyncData): Promise<void> {
    const store = structuredClone(this.store);
    const local = localSetFor(store, meetId);
    if (local.adopted) {
      // the old profiles were uploaded for this meeting: they are its profiles now
      store.meetings[meetId] = structuredClone(local.set!);
      delete store.unassigned;
    }
    const stillDirty = !sameJson(uploaded, syncDataOf(store.meetings[meetId] ?? local.set!));
    store.sync[meetId] = syncedState(version, stillDirty);
    await this.persistStore(store);
  }

  /** Embeds local images (paths, file:// URLs) as data URLs before an upload; images over 2 MB stay paths. */
  async prepareUpload(_meetId: string, data: DisplaySyncData): Promise<{data: unknown; warnings: string[]}> {
    const ipc = this.ipc();
    if (!ipc) return {data, warnings: []};
    const response = await ipc.invoke('display:embed-images', data);
    return {data: response?.value ?? data, warnings: response?.warnings ?? []};
  }

  // --- storage ----------------------------------------------------------------------------------------------

  private setStore(store: DisplayStore): void {
    this.store = store;
    this.configSubject.next(effectiveConfig(store));
    this.oldProfilesSubject.next(offerUnassignedExport(store));
  }

  private async persistStore(store: DisplayStore): Promise<boolean> {
    this.setStore(store);
    try {
      const ipc = this.ipc();
      if (ipc) {
        const response = await ipc.invoke('display:set-config', store);
        return !!response?.success;
      }
      window.localStorage.setItem(DISPLAY_CONFIG_STORAGE_KEY, JSON.stringify(store));
      return true;
    } catch (error) {
      console.error('[DisplayConfigService] Saving the display config failed:', error);
      return false;
    }
  }

  private ipc() {
    return this.electron.isElectron && this.electron.ipcRenderer ? this.electron.ipcRenderer : null;
  }
}
