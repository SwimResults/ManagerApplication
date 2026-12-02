// Sync of meeting settings with meeting-service (docs/architecture.md "Meeting settings sync"): pure decisions.

/** Local sync state of one settings kind for one meeting, stored next to the local data. */
export interface SyncState {
  /** Server version the local data is based on (0: never synced). */
  serverVersion: number;
  /** Changed locally since the last sync. */
  dirty: boolean;
  /** ISO time of the last successful sync. */
  lastSyncedAt?: string;
}

export type SyncAction = 'upload' | 'download' | 'conflict' | 'nothing';

/**
 * What to do for one kind. `local` undefined: never synced on this PC, so local data (if any) counts as unsynced
 * changes. `serverVersion` undefined: the server has no document.
 */
export function decide(local: SyncState | undefined, hasLocalData: boolean, serverVersion: number | undefined): SyncAction {
  const dirty = local ? local.dirty : hasLocalData;
  if (serverVersion === undefined) {
    return dirty || hasLocalData ? 'upload' : 'nothing';
  }
  if (serverVersion === (local?.serverVersion ?? 0)) {
    return dirty ? 'upload' : 'nothing';
  }
  return dirty ? 'conflict' : 'download';
}

/** State after a successful upload or download of `version`; stays dirty if the data changed in the meantime. */
export function syncedState(version: number, stillDirty: boolean, now = new Date()): SyncState {
  return {serverVersion: version, dirty: stillDirty, lastSyncedAt: now.toISOString()};
}

/** Keeps only well-formed entries of a stored `sync` map (unknown input → {}). */
export function cleanSyncStates(raw: unknown): Record<string, SyncState> {
  const result: Record<string, SyncState> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [meeting, value] of Object.entries(raw as Record<string, unknown>)) {
    const v = value as Partial<SyncState> | null;
    if (!meeting || !v || typeof v !== 'object' || !Number.isInteger(v.serverVersion) || v.serverVersion! < 0 ||
      typeof v.dirty !== 'boolean') continue;
    result[meeting] = {serverVersion: v.serverVersion!, dirty: v.dirty};
    if (typeof v.lastSyncedAt === 'string') result[meeting].lastSyncedAt = v.lastSyncedAt;
  }
  return result;
}

/** Same JSON value (key order of objects ignored). */
export function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort()
      .filter(k => (value as Record<string, unknown>)[k] !== undefined)
      .map(k => [k, canonical((value as Record<string, unknown>)[k])]));
  }
  return value;
}
