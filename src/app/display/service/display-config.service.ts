import {inject, Injectable, NgZone} from '@angular/core';
import {BehaviorSubject} from 'rxjs';
import {ElectronService} from '../../core/service/electron.service';
import {DisplayConfig, DisplayProfile, StoredProfile} from '../model/display-profile';
import {DEFAULT_PRESET_ID, isPresetId} from '../model/display-presets';
import {
  allProfiles, createDefaultDisplayConfig, createExportEnvelope, duplicateProfile, findProfile, importProfiles,
  ImportResult, resolveProfile, ResolveOptions, uniqueName, validateDisplayConfig
} from '../functions/display-config.functions';

export const DISPLAY_CONFIG_STORAGE_KEY = 'displayConfig';

export interface DisplayExportResult {
  canceled: boolean;
  filePath?: string;
  error?: string;
  warnings?: string[];
}

/**
 * Display configuration in every window. Electron: persisted by main.js in display-config.json; a save notifies the
 * other windows (display:config-changed), which re-read it. Browser: localStorage.
 * Everything read is validated and migrated (validateDisplayConfig); presets are built in and read-only.
 */
@Injectable({
  providedIn: 'root'
})
export class DisplayConfigService {
  private electron = inject(ElectronService);
  private ngZone = inject(NgZone);

  private configSubject = new BehaviorSubject<DisplayConfig>(createDefaultDisplayConfig());
  config = this.configSubject.asObservable();

  /** Warnings of the last load (unknown keys, invalid values that were dropped). */
  loadWarnings: string[] = [];

  private loaded: Promise<void>;

  get configValue(): DisplayConfig {
    return this.configSubject.value;
  }

  constructor() {
    this.ipc()?.on('display:config-changed', () => void this.load());
    this.loaded = this.load();
  }

  /** Resolves once the stored config has been read. */
  whenLoaded(): Promise<void> {
    return this.loaded;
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

    let config = createDefaultDisplayConfig();
    this.loadWarnings = [];
    if (raw) {
      const result = validateDisplayConfig(raw);
      if (result.config) config = result.config;
      else console.warn('[DisplayConfigService] Stored display config ignored:', result.error);
      this.loadWarnings = result.warnings;
      if (result.warnings.length) console.warn('[DisplayConfigService] Display config warnings:', result.warnings);
    }
    this.ngZone.run(() => this.configSubject.next(config));
  }

  /** Validates, applies locally and persists. Returns false if the config is invalid or could not be written. */
  async save(config: DisplayConfig): Promise<boolean> {
    const result = validateDisplayConfig(JSON.parse(JSON.stringify(config)));
    if (!result.config) {
      console.error('[DisplayConfigService] Not saving an invalid config:', result.error);
      return false;
    }
    this.configSubject.next(result.config);
    try {
      const ipc = this.ipc();
      if (ipc) {
        const response = await ipc.invoke('display:set-config', result.config);
        return !!response?.success;
      }
      window.localStorage.setItem(DISPLAY_CONFIG_STORAGE_KEY, JSON.stringify(result.config));
      return true;
    } catch (error) {
      console.error('[DisplayConfigService] Saving the display config failed:', error);
      return false;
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
    const envelope = createExportEnvelope(this.configValue, profileIds);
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

  private ipc() {
    return this.electron.isElectron && this.electron.ipcRenderer ? this.electron.ipcRenderer : null;
  }
}
