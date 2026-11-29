import {
  ASPECTS, COLUMN_IDS, DeepPartial, DISPLAY_CONFIG_FORMAT, DISPLAY_CONFIG_VERSION, DisplayConfig, DisplayExportEnvelope,
  DisplayProfile, FONT_IDS, StoredScene, FOOTER_ITEMS, HEADER_ITEMS, NAME_FORMATS, NAME_SOURCES, POINTS_COURSES, SCENE_TYPES, SceneConfig, SORT_KEYS,
  StoredProfile
} from '../model/display-profile';
import {DEFAULT_PRESET_ID, DEFAULT_PROFILE, isPresetId, PRESETS, STANDARD_SCENES} from '../model/display-presets';

// --- defaults, lookup, resolve --------------------------------------------------------------------------------

export function createDefaultDisplayConfig(): DisplayConfig {
  return {
    format: DISPLAY_CONFIG_FORMAT,
    version: DISPLAY_CONFIG_VERSION,
    profiles: [],
    defaultProfileId: DEFAULT_PRESET_ID,
    nameSource: 'timingFirst',
    pointsCourse: 'LCM',
    windows: [],
  };
}

/** Presets first, then the user's profiles. */
export function allProfiles(config: DisplayConfig): StoredProfile[] {
  return [...PRESETS, ...config.profiles];
}

export function findProfile(config: DisplayConfig, id: string | undefined): StoredProfile | undefined {
  return id ? allProfiles(config).find(p => p.id === id) : undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Objects merge recursively, arrays and primitives replace. `undefined` in the override keeps the base value. */
export function deepMerge<T>(base: T, override: DeepPartial<T> | undefined): T {
  if (override === undefined) return clone(base);
  if (!isPlainObject(base) || !isPlainObject(override)) return clone(override as T);
  const result: Record<string, unknown> = clone(base) as Record<string, unknown>;
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    result[key] = key in result ? deepMerge(result[key], value as never) : clone(value);
  }
  return result as T;
}

function clone<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value));
}

/** Base scenes, overridden by id, plus the profile's own (custom) scenes. */
function mergeScenes(base: SceneConfig[], override: StoredScene[] | undefined): SceneConfig[] {
  const scenes = clone(base);
  for (const scene of override ?? []) {
    const index = scenes.findIndex(s => s.id === scene.id);
    if (index >= 0) scenes[index] = deepMerge(scenes[index], scene as DeepPartial<SceneConfig>);
    else if (scene.id && scene.type) scenes.push({enabled: true, ...scene} as SceneConfig);
  }
  return scenes;
}

function mergeProfile(base: DisplayProfile, override: StoredProfile): DisplayProfile {
  const merged = deepMerge(base, override as DeepPartial<DisplayProfile>);
  merged.scenes = mergeScenes(base.scenes, override.scenes);
  return merged;
}

export interface ResolveOptions {
  /** Current event is a final: apply the profile's final overrides (if enabled). */
  final?: boolean;
}

/**
 * Complete profile: DEFAULT_PROFILE ← preset it is based on ← the stored fields. With `final`, the final overrides
 * (theme, header, title → header.finalBadgeText) are applied on top.
 */
export function resolveProfile(profile: StoredProfile, options: ResolveOptions = {}): DisplayProfile {
  const presetId = isPresetId(profile.id) ? profile.id : profile.basedOn;
  const preset = PRESETS.find(p => p.id === presetId && p.id !== DEFAULT_PROFILE.id);
  let resolved = preset ? mergeProfile(DEFAULT_PROFILE, preset) : clone(DEFAULT_PROFILE);
  if (profile !== preset) resolved = mergeProfile(resolved, profile);
  resolved.id = profile.id;
  resolved.name = profile.name;
  if (profile.basedOn !== undefined) resolved.basedOn = profile.basedOn;
  else delete resolved.basedOn;

  return options.final ? applyFinalOverrides(resolved) : resolved;
}

/** The profile as shown for a final (if final overrides are enabled): theme, header and badge text overridden. */
export function applyFinalOverrides(profile: DisplayProfile): DisplayProfile {
  const overrides = profile.finalOverrides;
  if (!profile.automation.finalOverrides || !overrides) return profile;
  const result = clone(profile);
  if (overrides.theme) result.theme = deepMerge(result.theme, overrides.theme);
  if (overrides.header) result.header = deepMerge(result.header, overrides.header);
  if (overrides.title) result.header.finalBadgeText = overrides.title;
  return result;
}

/** Complete profile of the preset a stored profile is based on (DEFAULT_PROFILE without one): the base for diffs. */
export function baseProfileOf(profile: StoredProfile): DisplayProfile {
  return resolveProfile({id: profile.basedOn ?? DEFAULT_PROFILE.id, name: ''});
}

/** Only what differs from `base` (undefined if equal). Arrays and primitives compare as a whole. */
function diffValue(value: unknown, base: unknown): unknown {
  if (isPlainObject(value) && isPlainObject(base)) {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const d = diffValue(item, base[key]);
      if (d !== undefined) result[key] = d;
    }
    return Object.keys(result).length ? result : undefined;
  }
  if (value === undefined) return undefined;
  return JSON.stringify(value) === JSON.stringify(base) ? undefined : clone(value);
}

/**
 * Stored form of an edited profile: id, name, basedOn and only the fields that differ from its base preset.
 * Scenes are compared by id (custom scenes are stored whole). resolveProfile(diffProfile(p)) gives p again.
 */
export function diffProfile(profile: DisplayProfile, basedOn?: string): StoredProfile {
  const base = baseProfileOf({id: profile.id, name: profile.name, basedOn});
  const {id, name, scenes, basedOn: _ignored, ...rest} = profile;
  const {id: _baseId, name: _baseName, scenes: baseScenes, basedOn: _b, ...baseRest} = base;
  const stored: StoredProfile = {id, name, ...(diffValue(rest, baseRest) as object ?? {})};
  if (basedOn) stored.basedOn = basedOn;

  const sceneDiffs: StoredScene[] = [];
  for (const scene of scenes) {
    const baseScene = baseScenes.find(s => s.id === scene.id);
    if (!baseScene) {
      sceneDiffs.push(clone(scene));
      continue;
    }
    const d = diffValue(scene, baseScene) as Partial<SceneConfig> | undefined;
    if (d) sceneDiffs.push({...d, id: scene.id});
  }
  if (sceneDiffs.length) stored.scenes = sceneDiffs;
  return stored;
}

/** Immutable set of a nested value: returns a copy of `target` with `path` set to `value`. */
export function setIn<T>(target: T, path: (string | number)[], value: unknown): T {
  if (path.length === 0) return value as T;
  const [key, ...rest] = path;
  const source = (target ?? (typeof key === 'number' ? [] : {})) as Record<string | number, unknown>;
  const copy = (Array.isArray(source) ? [...source] : {...source}) as Record<string | number, unknown>;
  copy[key] = setIn(source[key], rest, value);
  return copy as T;
}

// --- ids, profile management --------------------------------------------------------------------------------

export function newProfileId(): string {
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Editable copy: a preset copy stores only id/name/basedOn; a user profile copy keeps its fields. */
export function duplicateProfile(source: StoredProfile, name: string): StoredProfile {
  if (isPresetId(source.id)) return {id: newProfileId(), name, basedOn: source.id};
  return {...clone(source), id: newProfileId(), name};
}

export function uniqueName(name: string, existing: string[]): string {
  if (!existing.includes(name)) return name;
  for (let i = 2; ; i++) {
    const candidate = `${name} (${i})`;
    if (!existing.includes(candidate)) return candidate;
  }
}

// --- schema validation ------------------------------------------------------------------------------------------

type Schema =
  | 'string' | 'number' | 'boolean' | 'fill'
  /** 'start' or a positive number of seconds. */
  | 'startOrSeconds'
  | {enum: readonly (string | number)[]}
  | {object: Record<string, Schema>}
  | {array: Schema}
  | {record: Schema};

const S = (o: Record<string, Schema>): Schema => ({object: o});
const E = (values: readonly (string | number)[]): Schema => ({enum: values});
const ALIGN = E(['left', 'center', 'right']);

const SCENE_SCHEMA: Schema = S({
  id: 'string', type: E(SCENE_TYPES), name: 'string', enabled: 'boolean', title: 'string', subtitle: 'string',
  body: 'string', image: 'string', countdownTo: 'string', showClock: 'boolean', showLogo: 'boolean',
  showNextEvent: 'boolean', align: ALIGN, textScale: 'number', background: 'fill', textColor: 'string',
});

const THEME_FIELDS: Record<string, Schema> = {
  background: 'fill', text: 'string', mutedText: 'string', accent: 'string', headerBackground: 'fill',
  rowBackground: 'string', rowAltBackground: 'string', rowSeparator: 'string', laneColors: {array: 'string'},
  highlight: S({first: 'string', second: 'string', third: 'string', finished: 'string', running: 'string', dq: 'string'}),
  font: S({family: E(FONT_IDS), weight: 'number', nameWeight: 'number', timeFamily: E(FONT_IDS), uppercaseNames: 'boolean'}),
  fontScale: S({header: 'number', table: 'number', footer: 'number'}),
};
const HEADER_FIELDS: Record<string, Schema> = {
  visible: 'boolean', height: 'number', left: {array: E(HEADER_ITEMS)}, center: {array: E(HEADER_ITEMS)},
  right: {array: E(HEADER_ITEMS)}, customText: 'string', finalBadgeText: 'string',
};

export const PROFILE_SCHEMA: Schema = S({
  id: 'string', name: 'string', basedOn: 'string',
  canvas: S({
    aspect: E(ASPECTS), customRatio: 'number',
    safeArea: S({top: 'number', right: 'number', bottom: 'number', left: 'number'}),
    scale: 'number', minRows: 'number', rowGap: 'number', rotate: E([0, 90, 180, 270]), reducedMotion: 'boolean',
    pixel: S({enabled: 'boolean', width: 'number', height: 'number', x: 'number', y: 'number', integerScale: 'boolean'}),
  }),
  theme: S(THEME_FIELDS),
  header: S(HEADER_FIELDS),
  footer: S({visible: 'boolean', height: 'number', items: {array: E(FOOTER_ITEMS)}, tickerText: 'string', sponsors: {array: 'string'}}),
  table: S({
    columns: {array: S({id: E(COLUMN_IDS), width: 'number', align: ALIGN, visible: 'boolean', label: 'string', showIn: {array: 'string'}})},
    emptyLanes: E(['show', 'hide', 'dim']), nameFormat: E(NAME_FORMATS), teamFormat: E(['full', 'short', 'hidden']),
    showHeaderRow: 'boolean', splitDisplay: E(['latest', 'latestWithMeter', 'all']), finishFlash: 'boolean',
    reorderAnimation: 'boolean', textOverflow: E(['shrink', 'ellipsis']), splitColumns: E(['auto', 1, 2]),
    liveDiff: 'boolean',
  }),
  time: S({format: E(['auto', 'm:ss,hh', 'ss,hh']), decimal: E([',', '.']), runningPrecision: E(['tenths', 'hundredths']), diffSign: 'boolean'}),
  results: S({sortKey: E(SORT_KEYS), ranking: E(['onFinish', 'live']), podium: 'boolean'}),
  automation: S({
    autoResults: 'boolean', resultsSeconds: 'number', autoNextHeat: 'boolean', nextHeatUntil: 'startOrSeconds', autoBreak: 'boolean',
    breakAfterMinutes: 'number', finalOverrides: 'boolean',
  }),
  finalOverrides: S({theme: S(THEME_FIELDS), header: S(HEADER_FIELDS), title: 'string'}),
  scenes: {array: SCENE_SCHEMA},
  shortcuts: {record: 'string'},
});

/** Keeps what matches the schema; reports unknown keys and wrong types (dropped) instead of failing. */
function sanitize(value: unknown, schema: Schema, path: string, warnings: string[]): unknown {
  const wrong = () => { warnings.push(`${path}: invalid value ${JSON.stringify(value)?.slice(0, 60)}, ignored`); return undefined; };

  if (schema === 'string') return typeof value === 'string' ? value : wrong();
  if (schema === 'number') return typeof value === 'number' && Number.isFinite(value) ? value : wrong();
  if (schema === 'boolean') return typeof value === 'boolean' ? value : wrong();
  if (schema === 'startOrSeconds') return value === 'start' || (typeof value === 'number' && value > 0) ? value : wrong();
  if (schema === 'fill') {
    if (typeof value === 'string') return value;
    if (isPlainObject(value) && typeof value['gradient'] === 'string') return {gradient: value['gradient']};
    if (isPlainObject(value) && typeof value['image'] === 'string') {
      return {
        image: value['image'],
        fit: value['fit'] === 'contain' ? 'contain' : 'cover',
        dim: typeof value['dim'] === 'number' ? value['dim'] : 0,
      };
    }
    return wrong();
  }
  if ('enum' in schema) return schema.enum.includes(value as string | number) ? value : wrong();
  if ('array' in schema) {
    if (!Array.isArray(value)) return wrong();
    return value.map((item, i) => sanitize(item, schema.array, `${path}[${i}]`, warnings)).filter(item => item !== undefined);
  }
  if ('record' in schema) {
    if (!isPlainObject(value)) return wrong();
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const clean = sanitize(item, schema.record, `${path}.${key}`, warnings);
      if (clean !== undefined) result[key] = clean;
    }
    return result;
  }
  if (!isPlainObject(value)) return wrong();
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    const fieldSchema = schema.object[key];
    if (!fieldSchema) {
      warnings.push(`${path}.${key}: unknown key, ignored`);
      continue;
    }
    if (item === undefined || item === null) continue;
    const clean = sanitize(item, fieldSchema, `${path}.${key}`, warnings);
    if (clean !== undefined) result[key] = clean;
  }
  return result;
}

/** One stored profile, cleaned; undefined if it has no id/name. Columns/scenes without id are dropped. */
export function sanitizeProfile(raw: unknown, path: string, warnings: string[]): StoredProfile | undefined {
  if (!isPlainObject(raw) || typeof raw['id'] !== 'string' || !raw['id'] || typeof raw['name'] !== 'string') {
    warnings.push(`${path}: profile without id or name, ignored`);
    return undefined;
  }
  const profile = sanitize(raw, PROFILE_SCHEMA, path, warnings) as StoredProfile;
  if (profile.table?.columns) profile.table.columns = profile.table.columns.filter(c => c && c.id);
  if (profile.scenes) {
    // Changes to a built-in scene are stored as a diff without `type` (it comes from the base scene with that id);
    // only custom scenes need their own type.
    profile.scenes = profile.scenes.filter((s, i) => {
      const ok = !!s?.id && (!!s.type || STANDARD_SCENES.some(standard => standard.id === s.id));
      if (!ok) warnings.push(`${path}.scenes[${i}]: scene without id or type, ignored`);
      return ok;
    });
  }
  return profile;
}

// --- migration ----------------------------------------------------------------------------------------------------

/** Migrations from version n to n+1, keyed by n. Add one whenever DISPLAY_CONFIG_VERSION is raised. */
export type DisplayMigration = (raw: Record<string, unknown>) => Record<string, unknown>;
export const DISPLAY_MIGRATIONS: Record<number, DisplayMigration> = {};

export interface MigrationResult {
  raw?: Record<string, unknown>;
  error?: string;
}

/** Checks format and version and migrates older versions step by step to DISPLAY_CONFIG_VERSION. */
export function migrateDisplayConfig(raw: unknown, migrations: Record<number, DisplayMigration> = DISPLAY_MIGRATIONS,
                                     current = DISPLAY_CONFIG_VERSION): MigrationResult {
  if (!isPlainObject(raw) || raw['format'] !== DISPLAY_CONFIG_FORMAT) return {error: 'not a SwimResults display file'};
  let version = raw['version'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return {error: 'missing or invalid version'};
  if (version > current) return {error: `version ${version} is newer than this app supports (${current})`};

  let migrated: Record<string, unknown> = clone(raw);
  while (version < current) {
    const migration = migrations[version];
    if (!migration) return {error: `no migration from version ${version}`};
    migrated = migration(migrated);
    version++;
    migrated['version'] = version;
  }
  return {raw: migrated};
}

// --- validation -----------------------------------------------------------------------------------------------

export interface DisplayConfigValidation {
  config?: DisplayConfig;
  error?: string;
  warnings: string[];
}

/**
 * Validates (and migrates) a stored config. Invalid parts are dropped with a warning; only a wrong format or an
 * unsupported version is an error. Profiles with preset ids or duplicate ids are dropped.
 */
export function validateDisplayConfig(raw: unknown): DisplayConfigValidation {
  const warnings: string[] = [];
  const migration = migrateDisplayConfig(raw);
  if (!migration.raw) return {error: migration.error, warnings};
  const input = migration.raw;
  const config = createDefaultDisplayConfig();

  const profiles = Array.isArray(input['profiles']) ? input['profiles'] : [];
  if (!Array.isArray(input['profiles'])) warnings.push('profiles: missing, using none');
  profiles.forEach((p, i) => {
    const profile = sanitizeProfile(p, `profiles[${i}]`, warnings);
    if (!profile) return;
    if (isPresetId(profile.id) || config.profiles.some(other => other.id === profile.id)) {
      warnings.push(`profiles[${i}]: id "${profile.id}" is reserved or used twice, ignored`);
      return;
    }
    config.profiles.push(profile);
  });

  const defaultId = input['defaultProfileId'];
  if (typeof defaultId === 'string' && findProfile(config, defaultId)) config.defaultProfileId = defaultId;
  else if (defaultId !== undefined) warnings.push(`defaultProfileId: "${defaultId}" not found, using default`);

  if (NAME_SOURCES.includes(input['nameSource'] as never)) config.nameSource = input['nameSource'] as DisplayConfig['nameSource'];
  else if (input['nameSource'] !== undefined) warnings.push(`nameSource: invalid value, using ${config.nameSource}`);

  if (POINTS_COURSES.includes(input['pointsCourse'] as never)) config.pointsCourse = input['pointsCourse'] as DisplayConfig['pointsCourse'];
  else if (input['pointsCourse'] !== undefined) warnings.push(`pointsCourse: invalid value, using ${config.pointsCourse}`);

  if (Array.isArray(input['windows'])) {
    config.windows = input['windows'].filter(w => isPlainObject(w) && typeof w['profileId'] === 'string') as DisplayConfig['windows'];
  }

  const known = ['format', 'version', 'profiles', 'defaultProfileId', 'nameSource', 'pointsCourse', 'windows'];
  Object.keys(input).filter(k => !known.includes(k)).forEach(k => warnings.push(`${k}: unknown key, ignored`));
  return {config, warnings};
}

// --- export / import ----------------------------------------------------------------------------------------------

/** Export file for the given profiles (all user profiles if no ids). Presets are exported as a profile based on them. */
export function createExportEnvelope(config: DisplayConfig, profileIds?: string[], now = new Date()): DisplayExportEnvelope {
  const ids = profileIds ?? config.profiles.map(p => p.id);
  const profiles = ids
    .map(id => findProfile(config, id))
    .filter((p): p is StoredProfile => !!p)
    .map(p => isPresetId(p.id) ? {id: newProfileId(), name: p.name, basedOn: p.id} : clone(p));
  return {format: DISPLAY_CONFIG_FORMAT, version: DISPLAY_CONFIG_VERSION, exportedAt: now.toISOString(), profiles};
}

export interface ImportResult {
  config?: DisplayConfig;
  /** Profiles added (with their final ids and names). */
  added: StoredProfile[];
  error?: string;
  warnings: string[];
}

/** Adds the profiles of an export file to the config. Ids/names already in use get new ones. */
export function importProfiles(config: DisplayConfig, raw: unknown): ImportResult {
  const warnings: string[] = [];
  const migration = migrateDisplayConfig(raw);
  if (!migration.raw) return {added: [], error: migration.error, warnings};

  const list = migration.raw['profiles'];
  if (!Array.isArray(list) || list.length === 0) return {added: [], error: 'the file contains no profiles', warnings};

  const next: DisplayConfig = clone(config);
  const added: StoredProfile[] = [];
  list.forEach((p, i) => {
    const profile = sanitizeProfile(p, `profiles[${i}]`, warnings);
    if (!profile) return;
    if (findProfile(next, profile.id)) profile.id = newProfileId();
    profile.name = uniqueName(profile.name, allProfiles(next).map(other => other.name));
    if (profile.basedOn && !PRESETS.some(preset => preset.id === profile.basedOn)) {
      warnings.push(`profiles[${i}].basedOn: unknown preset "${profile.basedOn}", using the default`);
      delete profile.basedOn;
    }
    next.profiles.push(profile);
    added.push(profile);
  });
  if (added.length === 0) return {added, error: 'no valid profiles in the file', warnings};
  return {config: next, added, warnings};
}
