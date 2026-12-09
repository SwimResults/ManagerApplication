// Local display file (display-config.json) since store version 2: profile sets per meeting, synced with the server
// as settings kind `display` (docs/display.md "Storage"). Pure, so the service, main.js tests and specs share it.

import {DISPLAY_CONFIG_FORMAT, DISPLAY_CONFIG_VERSION, DisplayConfig, StoredProfile, WindowAssignment} from '../model/display-profile';
import {NameSource} from '../model/display-model';
import {cleanSyncStates, SyncState} from '../../core/settings-sync/settings-sync.functions';
import {createDefaultDisplayConfig, validateDisplayConfig} from './display-config.functions';

/** Version of the local file. Profile sets (exports, server data) keep DISPLAY_CONFIG_VERSION. */
export const DISPLAY_STORE_VERSION = 2;

/** What belongs to a meeting: its profiles, default profile and name source. */
export interface DisplayProfileSet {
  profiles: StoredProfile[];
  defaultProfileId: string;
  nameSource: NameSource;
}

/** Server data of kind `display` (a profile set in the export format). */
export interface DisplaySyncData extends DisplayProfileSet {
  format: typeof DISPLAY_CONFIG_FORMAT;
  version: number;
}

export interface DisplayStore {
  format: typeof DISPLAY_CONFIG_FORMAT;
  version: typeof DISPLAY_STORE_VERSION;
  /** Profile set per meet_id. */
  meetings: Record<string, DisplayProfileSet>;
  /** Server sync state per meet_id. */
  sync: Record<string, SyncState>;
  /** Meeting selected in the main window (display windows follow it through the file). */
  currentMeeting?: string;
  /** Profiles from before store version 2, not yet taken over by a meeting. */
  unassigned?: DisplayProfileSet;
  /** Which window runs on which screen: belongs to the PC, not to a meeting. */
  windows: WindowAssignment[];
}

export function createDefaultStore(): DisplayStore {
  return {format: DISPLAY_CONFIG_FORMAT, version: DISPLAY_STORE_VERSION, meetings: {}, sync: {}, windows: []};
}

export function emptySet(): DisplayProfileSet {
  const config = createDefaultDisplayConfig();
  return {profiles: [], defaultProfileId: config.defaultProfileId, nameSource: config.nameSource};
}

export function setOf(config: DisplayProfileSet): DisplayProfileSet {
  return {profiles: structuredClone(config.profiles), defaultProfileId: config.defaultProfileId, nameSource: config.nameSource};
}

export function syncDataOf(set: DisplayProfileSet): DisplaySyncData {
  return {format: DISPLAY_CONFIG_FORMAT, version: DISPLAY_CONFIG_VERSION, ...setOf(set)};
}

/** Validates a profile set (server data, or one meeting of the file); null if it is no display profile set. */
export function parseProfileSet(raw: unknown, path: string, warnings: string[]): DisplayProfileSet | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const {windows: _windows, ...rest} = raw as Record<string, unknown>;
  const result = validateDisplayConfig({format: DISPLAY_CONFIG_FORMAT, version: DISPLAY_CONFIG_VERSION, ...rest});
  warnings.push(...result.warnings.map(w => `${path}.${w}`));
  return result.config ? setOf(result.config) : null;
}

export interface DisplayStoreParse {
  store?: DisplayStore;
  error?: string;
  warnings: string[];
  /** The file had the old shape (one profile set for the PC) and was migrated. */
  migrated?: boolean;
}

/**
 * Reads display-config.json. Version 1 (one profile set per PC) becomes `unassigned`; its windows stay. Invalid
 * meetings are dropped with a warning.
 */
export function parseDisplayStore(raw: unknown): DisplayStoreParse {
  const warnings: string[] = [];
  const value = raw as Record<string, unknown> | null;
  if (!value || typeof value !== 'object' || value['format'] !== DISPLAY_CONFIG_FORMAT) {
    return {error: 'not a SwimResults display file', warnings};
  }
  const version = value['version'];
  if (typeof version === 'number' && version > DISPLAY_STORE_VERSION) {
    return {error: `version ${version} is newer than this app supports (${DISPLAY_STORE_VERSION})`, warnings};
  }

  if (version !== DISPLAY_STORE_VERSION) {
    const old = validateDisplayConfig(raw);
    if (!old.config) return {error: old.error, warnings: old.warnings};
    const store = createDefaultStore();
    store.windows = old.config.windows;
    if (old.config.profiles.length || old.config.defaultProfileId !== emptySet().defaultProfileId ||
      old.config.nameSource !== emptySet().nameSource) {
      store.unassigned = setOf(old.config);
    }
    return {store, warnings: old.warnings, migrated: true};
  }

  const store = createDefaultStore();
  const meetings = value['meetings'];
  if (meetings && typeof meetings === 'object' && !Array.isArray(meetings)) {
    for (const [meetId, set] of Object.entries(meetings as Record<string, unknown>)) {
      const parsed = parseProfileSet(set, `meetings.${meetId}`, warnings);
      if (parsed && meetId) store.meetings[meetId] = parsed;
      else warnings.push(`meetings.${meetId}: invalid, ignored`);
    }
  }
  store.sync = cleanSyncStates(value['sync']);
  if (typeof value['currentMeeting'] === 'string' && value['currentMeeting']) store.currentMeeting = value['currentMeeting'];
  if (value['unassigned'] !== undefined) {
    const unassigned = parseProfileSet(value['unassigned'], 'unassigned', warnings);
    if (unassigned) store.unassigned = unassigned;
  }
  if (Array.isArray(value['windows'])) {
    store.windows = value['windows'].filter(w => w && typeof w === 'object' && typeof w['profileId'] === 'string');
  }
  return {store, warnings};
}

/**
 * The meeting's local profile set: its own, else the old profiles (`adopted`: they would become the meeting's on the
 * first save or upload), else none.
 */
export function localSetFor(store: DisplayStore, meetId: string | undefined): {set?: DisplayProfileSet; adopted: boolean} {
  if (meetId && store.meetings[meetId]) return {set: store.meetings[meetId], adopted: false};
  if (store.unassigned) return {set: store.unassigned, adopted: true};
  return {adopted: false};
}

/** The config the rest of the app works with: the current meeting's profile set plus this PC's windows. */
export function effectiveConfig(store: DisplayStore): DisplayConfig {
  const set = localSetFor(store, store.currentMeeting).set ?? emptySet();
  return {format: DISPLAY_CONFIG_FORMAT, version: DISPLAY_CONFIG_VERSION, ...setOf(set), windows: structuredClone(store.windows)};
}

/**
 * Writes an effective config back: the profile set to the current meeting (or to `unassigned` while no meeting was
 * ever selected), the windows to the PC. A meeting that showed the old profiles takes them over (`unassigned` is
 * cleared) when it changes them. `setChanged`: the meeting's profile set differs from before.
 */
export function applyEffectiveConfig(store: DisplayStore, config: DisplayConfig): {store: DisplayStore; setChanged: boolean} {
  const next = structuredClone(store);
  next.windows = structuredClone(config.windows);
  const set = setOf(config);
  const meetId = store.currentMeeting;
  if (!meetId) {
    const before = JSON.stringify(store.unassigned ?? emptySet());
    if (before !== JSON.stringify(set)) next.unassigned = set;
    return {store: next, setChanged: false};
  }
  const local = localSetFor(store, meetId);
  const before = JSON.stringify(local.set ?? emptySet());
  const setChanged = before !== JSON.stringify(set);
  if (setChanged) {
    next.meetings[meetId] = set;
    if (local.adopted) delete next.unassigned;
  }
  return {store: next, setChanged};
}

/** Whether the old profiles should be offered for export: a meeting has its own profiles and they are still there. */
export function offerUnassignedExport(store: DisplayStore): boolean {
  return !!store.unassigned?.profiles.length && !!store.currentMeeting && !!store.meetings[store.currentMeeting];
}
