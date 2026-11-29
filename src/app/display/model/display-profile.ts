// Display configuration: profiles (look, layout, columns, scenes, automation) and the persisted config envelope.
// Stored profiles are partial; resolveProfile() fills missing fields from the preset they are based on
// (or DEFAULT_PROFILE). See docs/plans/display.md "Configuration format".

import {NameSource, SortKey} from './display-model';
import {PointsCourse} from './points-base-times';

export const DISPLAY_CONFIG_FORMAT = 'swimresults-display';
export const DISPLAY_CONFIG_VERSION = 1;
export const DISPLAY_FILE_EXTENSION = 'srdisplay';

export const FONT_IDS = ['system', 'inter', 'roboto-condensed', 'barlow-condensed', 'oswald', 'roboto-mono', 'pixel'] as const;
export type FontId = typeof FONT_IDS[number];

export const SCENE_TYPES = ['live', 'results', 'nextHeat', 'startList', 'break', 'message', 'logo', 'blank'] as const;
export type SceneType = typeof SCENE_TYPES[number];
/** Custom scene types: copies of these with their own content and style. */
export const CUSTOM_SCENE_TYPES: readonly SceneType[] = ['break', 'message', 'logo'];
/** Built-in scenes use their type as id; custom scenes have their own id. */
export type SceneId = string;

export const HEADER_ITEMS = ['eventNumber', 'eventName', 'heat', 'heatOfCount', 'runningTime', 'clock', 'meetingName',
  'meetingLogo', 'stateIndicator', 'finalBadge', 'customText'] as const;
export type HeaderItem = typeof HEADER_ITEMS[number];

export const FOOTER_ITEMS = ['nextHeat', 'ticker', 'sponsors', 'liveUrl', 'qrCode', 'clock'] as const;
export type FooterItem = typeof FOOTER_ITEMS[number];

export const COLUMN_IDS = ['lane', 'rank', 'name', 'year', 'team', 'registrationTime', 'meter', 'lap', 'lastSplit',
  'finalTime', 'time', 'diffToRegistration', 'diffToLeader', 'points', 'status'] as const;
/** 'time' = last split while running, final time when finished. */
export type ColumnId = typeof COLUMN_IDS[number];

export const NAME_FORMATS = ['first last', 'last, first', 'LAST first', 'f. last', 'last', 'first'] as const;
export const ASPECTS = ['fill', '16:9', '4:3', '21:9', '3:1', '1:1', 'custom'] as const;
export const SORT_KEYS: readonly SortKey[] = ['finalTime', 'diffToRegistration', 'closestToRegistration', 'points', 'lane'];
export const NAME_SOURCES: readonly NameSource[] = ['timingFirst', 'apiFirst', 'apiOnly', 'timingOnly'];
export const POINTS_COURSES: readonly PointsCourse[] = ['LCM', 'SCM'];

/** Colour, CSS gradient, or image (URL, absolute path or data URL). */
export type Fill = string | {gradient: string} | {image: string; fit: 'cover' | 'contain'; dim: number};

export interface ColumnConfig {
  id: ColumnId;
  /** Grid fraction (fr). */
  width: number;
  align: 'left' | 'center' | 'right';
  visible: boolean;
  label?: string;
  /** Only in these scenes; all table scenes if missing. */
  showIn?: SceneId[];
}

export interface PixelConfig {
  enabled: boolean;
  width: number;
  height: number;
  /** Offset of the pixel area in the window. */
  x: number;
  y: number;
  integerScale: boolean;
}

export interface SceneConfig {
  id: SceneId;
  type: SceneType;
  /** Label in the control bar (custom scenes). */
  name?: string;
  enabled: boolean;
  title?: string;
  subtitle?: string;
  body?: string;
  image?: string;
  /** ISO date-time or "HH:mm" (today). */
  countdownTo?: string;
  showClock?: boolean;
  showLogo?: boolean;
  showNextEvent?: boolean;
  align?: 'left' | 'center' | 'right';
  textScale?: number;
  background?: Fill;
  textColor?: string;
}

export interface DisplayTheme {
  background: Fill;
  text: string;
  mutedText: string;
  accent: string;
  headerBackground: Fill;
  rowBackground: string;
  rowAltBackground?: string;
  rowSeparator?: string;
  /** Per lane index (lane − firstLane), repeating. */
  laneColors?: string[];
  highlight: {first: string; second: string; third: string; finished: string; running: string; dq: string};
  font: {family: FontId; weight: number; nameWeight: number; timeFamily?: FontId; uppercaseNames: boolean};
  fontScale: {header: number; table: number; footer: number};
}

export interface DisplayHeader {
  visible: boolean;
  /** % of the canvas height. */
  height: number;
  left: HeaderItem[];
  center: HeaderItem[];
  right: HeaderItem[];
  customText: string;
  finalBadgeText: string;
}

export interface DisplayFooter {
  visible: boolean;
  /** % of the canvas height. */
  height: number;
  items: FooterItem[];
  tickerText: string;
  /** Image URLs/paths, rotated. */
  sponsors: string[];
}

export interface DisplayProfile {
  id: string;
  name: string;
  /** Preset id the profile was created from; its values fill missing fields. */
  basedOn?: string;
  canvas: {
    aspect: typeof ASPECTS[number];
    customRatio?: number;
    /** Overscan margins in % of the canvas. */
    safeArea: {top: number; right: number; bottom: number; left: number};
    /** Global size multiplier. */
    scale: number;
    /** Reserved rows, so 4 and 10 lanes look balanced. */
    minRows: number;
    /** Gap between rows in % of the row height. */
    rowGap: number;
    rotate: 0 | 90 | 180 | 270;
    reducedMotion: boolean;
    pixel?: PixelConfig;
  };
  theme: DisplayTheme;
  header: DisplayHeader;
  footer: DisplayFooter;
  table: {
    columns: ColumnConfig[];
    emptyLanes: 'show' | 'hide' | 'dim';
    nameFormat: typeof NAME_FORMATS[number];
    teamFormat: 'full' | 'short' | 'hidden';
    showHeaderRow: boolean;
    splitDisplay: 'latest' | 'latestWithMeter' | 'all';
    finishFlash: boolean;
    reorderAnimation: boolean;
    textOverflow: 'shrink' | 'ellipsis';
    /** Two table columns on very wide screens. */
    splitColumns: 'auto' | 1 | 2;
    /** Live scene: the diffToRegistration column counts running time − registration time until the lane finishes. */
    liveDiff: boolean;
  };
  time: {
    format: 'auto' | 'm:ss,hh' | 'ss,hh';
    decimal: ',' | '.';
    runningPrecision: 'tenths' | 'hundredths';
    diffSign: boolean;
  };
  results: {sortKey: SortKey; ranking: 'onFinish' | 'live'; podium: boolean};
  automation: {
    autoResults: boolean;
    resultsSeconds: number;
    autoNextHeat: boolean;
    nextHeatUntil: 'start' | number;
    autoBreak: boolean;
    /** Minutes without a start before the break scene (with autoBreak). */
    breakAfterMinutes: number;
    finalOverrides: boolean;
  };
  /** Applied to live/results when the event is a final. */
  finalOverrides?: {theme?: DeepPartial<DisplayTheme>; header?: Partial<DisplayHeader>; title?: string};
  /** Built-in scene options and custom scenes, merged by id with the base's scenes. */
  scenes: SceneConfig[];
  /** Key (e.g. "F1") → scene id. */
  shortcuts: Record<string, SceneId>;
}

export type DeepPartial<T> = T extends (infer U)[] ? U[] : T extends object ? {[K in keyof T]?: DeepPartial<T[K]>} : T;

/** Stored scene: built-in scene options (merged by id) or a custom scene (needs `type`). */
export type StoredScene = Partial<SceneConfig> & {id: SceneId};

/** What is stored and exported: id and name plus any fields that differ from the base. */
export type StoredProfile = DeepPartial<Omit<DisplayProfile, 'scenes'>> & {id: string; name: string; scenes?: StoredScene[]};

export interface WindowAssignment {
  screenId?: number;
  profileId: string;
  fullscreen?: boolean;
  bounds?: {x: number; y: number; width: number; height: number};
}

export interface DisplayConfig {
  format: typeof DISPLAY_CONFIG_FORMAT;
  version: number;
  /** User profiles; presets are built in and not stored. */
  profiles: StoredProfile[];
  /** A user profile or a preset id. */
  defaultProfileId: string;
  /** Which source wins for athlete names (global: the model is built once for all displays). */
  nameSource: NameSource;
  /** Pool length for World Aquatics points (global, like nameSource; the API has no pool length). */
  pointsCourse: PointsCourse;
  windows: WindowAssignment[];
}

/** Export file content (.srdisplay). */
export interface DisplayExportEnvelope {
  format: typeof DISPLAY_CONFIG_FORMAT;
  version: number;
  exportedAt: string;
  profiles: StoredProfile[];
}
