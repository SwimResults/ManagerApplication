// Pure helpers for the display renderer: canvas box, layout metrics, rows and columns per scene, cell texts,
// fills and fonts. Kept free of Angular so they can be unit-tested and reused by the settings preview.

import {DisplayEvent, DisplayHeatInfo, DisplayLane, DisplayModel} from '../model/display-model';
import {ColumnConfig, ColumnId, DisplayProfile, Fill, FontId, HeaderItem, SceneConfig, SceneType} from '../model/display-profile';
import {formatDisplayName, formatDisplayTime} from './display-format.functions';
import {sortAndRank} from './display-sort.functions';

// --- canvas -----------------------------------------------------------------------------------------------------

export interface CanvasBox {
  /** Position and size of the drawn canvas in the viewport (after rotation). */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Size the content is laid out in (swapped for 90/270° rotation). */
  logicalWidth: number;
  logicalHeight: number;
  rotate: 0 | 90 | 180 | 270;
  pixel: boolean;
}

const ASPECT_RATIOS: Record<string, number> = {'16:9': 16 / 9, '4:3': 4 / 3, '21:9': 21 / 9, '3:1': 3, '1:1': 1};

/** Width/height of the content, or null for 'fill'. */
export function aspectRatio(profile: DisplayProfile): number | null {
  const aspect = profile.canvas.aspect;
  if (aspect === 'fill') return null;
  if (aspect === 'custom') return profile.canvas.customRatio && profile.canvas.customRatio > 0 ? profile.canvas.customRatio : null;
  return ASPECT_RATIOS[aspect] ?? null;
}

/**
 * Where the canvas goes in a viewport. Pixel mode: exactly width×height px at x,y (1:1). Otherwise the whole
 * viewport ('fill') or the largest box with the profile's aspect ratio, centred (letterboxed).
 */
export function computeCanvasBox(viewWidth: number, viewHeight: number, profile: DisplayProfile): CanvasBox {
  const rotate = profile.canvas.rotate ?? 0;
  const sideways = rotate === 90 || rotate === 270;
  const pixel = profile.canvas.pixel;

  if (pixel?.enabled) {
    const width = sideways ? pixel.height : pixel.width;
    const height = sideways ? pixel.width : pixel.height;
    return {x: pixel.x, y: pixel.y, width, height, logicalWidth: pixel.width, logicalHeight: pixel.height, rotate, pixel: true};
  }

  let width = viewWidth;
  let height = viewHeight;
  const ratio = aspectRatio(profile);
  if (ratio) {
    const visualRatio = sideways ? 1 / ratio : ratio;
    if (viewWidth / viewHeight > visualRatio) width = viewHeight * visualRatio;
    else height = viewWidth / visualRatio;
  }
  return {
    x: (viewWidth - width) / 2, y: (viewHeight - height) / 2, width, height,
    logicalWidth: sideways ? height : width, logicalHeight: sideways ? width : height,
    rotate, pixel: false,
  };
}

// --- layout -----------------------------------------------------------------------------------------------------

/** Typical text length per column (characters), used to cap the font size by the available width. */
const COLUMN_CHARS: Record<ColumnId, number> = {
  lane: 2, rank: 3, name: 16, year: 4, team: 12, style: 8, registrationTime: 7, meter: 5, lap: 3, lastSplit: 7, finalTime: 7,
  time: 7, diffToRegistration: 6, diffToLeader: 6, points: 4, status: 3,
};
/** Typical text length per header item (characters), to cap the header font by the width. */
const HEADER_ITEM_CHARS: Record<HeaderItem, number> = {
  eventNumber: 6, eventName: 22, heat: 7, heatOfCount: 9, runningTime: 7, clock: 5, meetingName: 18, meetingLogo: 4,
  stateIndicator: 1.5, finalBadge: 0, customText: 12,
};
/** Room for the scene caption ("ERGEBNIS", 0.75em). */
const HEADER_CAPTION_CHARS = 7;
/** Average glyph width in em. */
const CHAR_WIDTH_EM = 0.56;

export interface DisplayLayout {
  safeTop: number;
  safeRight: number;
  safeBottom: number;
  safeLeft: number;
  headerHeight: number;
  footerHeight: number;
  headerRowHeight: number;
  rowHeight: number;
  rowGap: number;
  /** Side-by-side tables (very wide screens). */
  tableColumns: 1 | 2;
  rowsPerTable: number;
  fontSize: number;
  headerFontSize: number;
  footerFontSize: number;
  headerRowFontSize: number;
}

/**
 * Sizes for a canvas of width×height: header/footer heights, row height from the row count (at least minRows),
 * table font from the row height, capped so the columns' typical texts fit the width. Pixel mode uses whole pixels.
 */
export function computeLayout(width: number, height: number, profile: DisplayProfile, rowCount: number,
                              columns: ColumnConfig[], withTable = true): DisplayLayout {
  const pixel = !!profile.canvas.pixel?.enabled;
  const round = (v: number) => pixel ? Math.floor(v) : v;
  const safe = profile.canvas.safeArea;
  const safeTop = round(height * safe.top / 100);
  const safeBottom = round(height * safe.bottom / 100);
  const safeLeft = round(width * safe.left / 100);
  const safeRight = round(width * safe.right / 100);
  const innerWidth = Math.max(1, width - safeLeft - safeRight);
  const innerHeight = Math.max(1, height - safeTop - safeBottom);
  const scale = profile.canvas.scale > 0 ? profile.canvas.scale : 1;

  let headerHeight = profile.header.visible ? round(innerHeight * profile.header.height / 100) : 0;
  const footerHeight = profile.footer.visible ? round(innerHeight * profile.footer.height / 100) : 0;

  const wide = innerWidth / innerHeight >= 2.5;
  const split = profile.table.splitColumns;
  const tableColumns: 1 | 2 = withTable && (split === 2 || (split === 'auto' && wide && rowCount >= 8)) ? 2 : 1;
  const rowsPerTable = Math.max(1, Math.ceil(Math.max(rowCount, 1) / tableColumns), Math.ceil((profile.canvas.minRows || 1) / tableColumns));

  const bodyHeight = innerHeight - headerHeight - footerHeight;
  // header row (column labels) takes half a row
  const units = rowsPerTable + (profile.table.showHeaderRow ? 0.5 : 0);
  const rowHeight = round(bodyHeight / units);
  const headerRowHeight = profile.table.showHeaderRow ? round(rowHeight / 2) : 0;
  if (pixel) {
    // leftover pixels go to the header
    headerHeight += bodyHeight - rowHeight * rowsPerTable - headerRowHeight;
  }
  const rowGap = round(rowHeight * (profile.canvas.rowGap ?? 0) / 100);
  const content = rowHeight - rowGap;

  const tableWidth = innerWidth / tableColumns - (tableColumns > 1 ? innerWidth * 0.02 : 0);
  const chars = columns.reduce((sum, c) => sum + (COLUMN_CHARS[c.id] ?? 6), 0) || 20;
  const byWidth = tableWidth / (chars * CHAR_WIDTH_EM);
  const fontSize = Math.min(Math.min(content * 0.56, byWidth) * scale * profile.theme.fontScale.table, content * 0.85);
  const header = profile.header;
  const headerChars = [...header.left, ...header.center, ...header.right].reduce((sum, item) => sum + HEADER_ITEM_CHARS[item], 0)
    + HEADER_CAPTION_CHARS;
  const headerByWidth = innerWidth / (headerChars * CHAR_WIDTH_EM);
  const headerFontSize = Math.min(Math.min(headerHeight * 0.42, headerByWidth) * scale * profile.theme.fontScale.header, headerHeight * 0.8);
  const footerFontSize = Math.min(footerHeight * 0.5 * scale * profile.theme.fontScale.footer, footerHeight * 0.8);

  const snap = (v: number) => pixel ? Math.max(1, Math.floor(v)) : v;
  return {
    safeTop, safeRight, safeBottom, safeLeft,
    headerHeight, footerHeight, headerRowHeight, rowHeight, rowGap, tableColumns, rowsPerTable,
    fontSize: snap(fontSize), headerFontSize: snap(headerFontSize), footerFontSize: snap(footerFontSize),
    headerRowFontSize: snap(Math.min(fontSize * 0.6, headerRowHeight * 0.7)),
  };
}

// --- scenes -----------------------------------------------------------------------------------------------------

export const TABLE_SCENES: readonly SceneType[] = ['live', 'results', 'nextHeat', 'startList'];

export function isTableScene(type: SceneType): boolean {
  return TABLE_SCENES.includes(type);
}

/** The scene config for an id; unknown ids fall back to 'live'. */
export function findScene(profile: DisplayProfile, sceneId: string | undefined): SceneConfig {
  return profile.scenes.find(s => s.id === sceneId && s.enabled !== false)
    ?? profile.scenes.find(s => s.id === 'live')
    ?? {id: 'live', type: 'live', enabled: true};
}

export interface SceneTable {
  rows: DisplayLane[];
  event?: DisplayEvent;
  heat?: DisplayHeatInfo;
  /** i18n key of the scene caption (results, next heat, start list). */
  caption?: string;
  /** Show running time and state (live only). */
  live: boolean;
  /** i18n key shown instead of the table when there is nothing to show. */
  emptyText?: string;
}

/** Rows and header context of a table scene. Results are re-sorted with the profile's sort key. */
export function sceneTable(model: DisplayModel, profile: DisplayProfile, type: SceneType): SceneTable {
  let table: SceneTable;
  switch (type) {
    case 'results': {
      const result = model.result;
      if (result) {
        table = {
          rows: sortAndRank(result.lanes, profile.results.sortKey),
          event: result.eventInfo ?? model.event,
          heat: {number: result.heat, count: result.heatCount},
          caption: 'DISPLAY.SCENE.RESULTS', live: false,
        };
      } else {
        table = {rows: model.lanes, event: model.event, heat: model.heat, caption: 'DISPLAY.SCENE.RESULTS', live: false};
      }
      break;
    }
    case 'nextHeat':
      table = model.next
        ? {rows: model.next.lanes, event: model.next.event, heat: model.next.heat, caption: 'DISPLAY.SCENE.NEXT_HEAT', live: false}
        : {rows: [], caption: 'DISPLAY.SCENE.NEXT_HEAT', live: false, emptyText: 'DISPLAY.NO_NEXT_HEAT'};
      break;
    case 'startList':
      table = {rows: model.lanes, event: model.event, heat: model.heat, caption: 'DISPLAY.SCENE.START_LIST', live: false};
      break;
    default: {
      let rows = model.lanes;
      if (profile.table.liveDiff && model.phase === 'running' && model.runningTime >= 0) {
        rows = rows.map(l => withLiveDiff(l, model.runningTime));
      }
      if (profile.results.ranking === 'live') {
        // finished lanes, ranked like the result list; the rest keeps lane order
        const key = profile.results.sortKey === 'lane' ? 'finalTime' : profile.results.sortKey;
        const ranks = new Map(sortAndRank(rows, key).map(l => [l.lane, l.rank]));
        rows = rows.map(l => ({...l, rank: ranks.get(l.lane)}));
      }
      table = {rows, event: model.event, heat: model.heat, live: true};
    }
  }
  if (profile.table.emptyLanes === 'hide') table.rows = table.rows.filter(l => !l.empty);
  return table;
}

/** Live difference to the registration time for a lane that is still swimming. */
function withLiveDiff(lane: DisplayLane, runningTime: number): DisplayLane {
  if (lane.empty || lane.finished || lane.status || !lane.registrationTime || lane.registrationTime <= 0) return lane;
  return {...lane, liveDiffToRegistration: runningTime - lane.registrationTime};
}

/** Columns that are dropped when no row has a value. */
const COLLAPSIBLE: readonly ColumnId[] = ['rank', 'year', 'team', 'style', 'registrationTime', 'diffToRegistration', 'diffToLeader', 'points', 'status'];

/** Visible columns of a scene: profile columns shown in this scene, minus empty collapsible ones. */
export function visibleColumns(profile: DisplayProfile, sceneId: string, rows: DisplayLane[]): ColumnConfig[] {
  return profile.table.columns.filter(column => {
    if (!column.visible) return false;
    if (column.showIn && column.showIn.length > 0 && !column.showIn.includes(sceneId)) return false;
    if (column.id === 'team' && profile.table.teamFormat === 'hidden') return false;
    if (COLLAPSIBLE.includes(column.id)) return rows.some(row => !row.empty && cellText(row, column.id, profile) !== '');
    return true;
  });
}

/** Minimum width (em of the row font) per column, so numbers never shrink; name and team give way instead. */
const COLUMN_MIN_EM: Partial<Record<ColumnId, number>> = {
  lane: 2, rank: 2.2, year: 2.8, meter: 3.4, lap: 2, status: 2.8, points: 3, registrationTime: 5.4, lastSplit: 5.4,
  finalTime: 5.4, time: 5.4, diffToRegistration: 5, diffToLeader: 5,
};

export function gridTemplate(columns: ColumnConfig[]): string {
  return columns.map(c => {
    const fr = `${Math.max(0.1, c.width)}fr`;
    const min = COLUMN_MIN_EM[c.id];
    return min ? `minmax(${min}em, ${fr})` : `minmax(0, ${fr})`;
  }).join(' ');
}

/** Whether any footer item has something to show (an empty footer is not drawn). */
export function footerHasContent(profile: DisplayProfile, model: DisplayModel): boolean {
  return profile.footer.visible && profile.footer.items.some(item => {
    switch (item) {
      case 'nextHeat': return !!model.next;
      case 'ticker': return !!profile.footer.tickerText;
      case 'sponsors': return profile.footer.sponsors.length > 0;
      case 'liveUrl':
      case 'qrCode': return !!model.meeting?.liveUrl;
      case 'clock': return true;
    }
  });
}

// --- cell texts -------------------------------------------------------------------------------------------------

const TEAM_WORDS: [RegExp, string][] = [
  [/\s*e\.\s?V\.?$/i, ''],
  [/Schwimmsportverein/gi, 'SSV'],
  [/Schwimmverein/gi, 'SV'],
  [/Schwimmclub|Schwimmklub/gi, 'SC'],
  [/Schwimmgemeinschaft/gi, 'SG'],
  [/Sportverein/gi, 'SV'],
];

/** Shorter team name: common German club words abbreviated, "e.V." removed. */
export function shortTeamName(team: string): string {
  let short = team;
  for (const [pattern, replacement] of TEAM_WORDS) short = short.replace(pattern, replacement);
  return short.replace(/\s+/g, ' ').trim();
}

/** 'runningDiff' = a difference that counts with the running time: signed, with the running precision. */
export function formatProfileTime(units: number | undefined, profile: DisplayProfile, kind: 'time' | 'diff' | 'running' | 'runningDiff' = 'time'): string {
  const isDiff = kind === 'diff' || kind === 'runningDiff';
  if (units === undefined || units === null || (!isDiff && units < 0)) return '';
  const t = profile.time;
  return formatDisplayTime(units, {
    decimal: t.decimal,
    mode: t.format === 'm:ss,hh' ? 'minutes' : t.format === 'ss,hh' ? 'seconds' : 'auto',
    sign: isDiff && t.diffSign,
    precision: (kind === 'running' || kind === 'runningDiff') && t.runningPrecision === 'tenths' ? 'tenths' : 'hundredths',
  });
}

const STATUS_TEXT = {dq: 'DQ', dns: 'DNS', dnf: 'DNF'} as const;

/** Text of one cell. Empty lanes only show their lane number. */
export function cellText(lane: DisplayLane, column: ColumnId, profile: DisplayProfile): string {
  if (lane.empty && column !== 'lane') return '';
  switch (column) {
    case 'lane': return `${lane.lane}`;
    case 'rank': return lane.rank ? `${lane.rank}.` : '';
    case 'name': return formatDisplayName(lane, profile.table.nameFormat);
    case 'year': return lane.year ? `${lane.year}` : '';
    case 'style': return lane.style ?? '';
    case 'team': {
      const team = lane.team ?? '';
      return profile.table.teamFormat === 'short' ? shortTeamName(team) : profile.table.teamFormat === 'hidden' ? '' : team;
    }
    case 'registrationTime': return formatProfileTime(lane.registrationTime, profile);
    case 'meter': return lane.currentMeter > 0 ? `${lane.currentMeter}m` : '';
    case 'lap': return lane.lap > 0 ? `${lane.lap}` : '';
    case 'lastSplit': return formatProfileTime(lane.lastSplit, profile);
    case 'finalTime':
      if (lane.status) return STATUS_TEXT[lane.status];
      return lane.finished ? formatProfileTime(lane.finalTime, profile) : '';
    case 'time': {
      if (lane.status) return STATUS_TEXT[lane.status];
      if (lane.finished) return formatProfileTime(lane.finalTime, profile);
      if (lane.lastSplit === undefined) return '';
      const split = profile.table.splitDisplay;
      if (split === 'all') return lane.splits.map(s => formatProfileTime(s.time, profile)).join('  ');
      if (split === 'latestWithMeter') return `${lane.currentMeter}m  ${formatProfileTime(lane.lastSplit, profile)}`;
      return formatProfileTime(lane.lastSplit, profile);
    }
    case 'diffToRegistration':
      if (lane.finished) return formatProfileTime(lane.diffToRegistration, profile, 'diff');
      return formatProfileTime(lane.liveDiffToRegistration, profile, 'runningDiff');
    case 'diffToLeader': return lane.diffToLeader ? formatProfileTime(lane.diffToLeader, profile, 'diff') : '';
    case 'points': return lane.points ? `${lane.points}` : '';
    case 'status': return lane.status ? STATUS_TEXT[lane.status] : '';
  }
}

// --- look -------------------------------------------------------------------------------------------------------

const FONT_STACKS: Record<FontId, string> = {
  system: `system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`,
  inter: `'Inter Variable', system-ui, sans-serif`,
  'roboto-condensed': `'Roboto Condensed Variable', 'Arial Narrow', sans-serif`,
  'barlow-condensed': `'Barlow Condensed', 'Arial Narrow', sans-serif`,
  oswald: `'Oswald Variable', 'Arial Narrow', sans-serif`,
  'roboto-mono': `'Roboto Mono Variable', ui-monospace, monospace`,
  pixel: `'Silkscreen', ui-monospace, monospace`,
};

export function fontStack(font: FontId | undefined): string {
  return FONT_STACKS[font ?? 'system'] ?? FONT_STACKS.system;
}

/** Local absolute paths become file:// URLs; URLs and data URLs stay. */
export function imageUrl(src: string): string {
  if (/^(https?:|data:|file:|blob:)/i.test(src)) return src;
  if (src.startsWith('/') || /^[a-z]:[\\/]/i.test(src)) return 'file://' + encodeURI(src.replace(/\\/g, '/')).replace(/^\/?/, '/');
  return src;
}

/** CSS `background` for a fill. */
export function fillCss(fill: Fill | undefined): string {
  if (!fill) return 'transparent';
  if (typeof fill === 'string') return fill;
  if ('gradient' in fill) return fill.gradient;
  const dim = Math.min(1, Math.max(0, fill.dim ?? 0));
  const url = imageUrl(fill.image).replace(/"/g, '%22');
  return `linear-gradient(rgba(0,0,0,${dim}), rgba(0,0,0,${dim})), url("${url}") center / ${fill.fit === 'contain' ? 'contain' : 'cover'} no-repeat`;
}

/** Colour of a lane block, if the profile has lane colours. */
export function laneColor(lane: number, profile: DisplayProfile, firstLane: number): string | undefined {
  const colors = profile.theme.laneColors;
  if (!colors || colors.length === 0) return undefined;
  const index = ((lane - firstLane) % colors.length + colors.length) % colors.length;
  return colors[index];
}

// --- clock and countdown ----------------------------------------------------------------------------------------

export function clockText(now: Date): string {
  return `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
}

/** "HH:mm" (today) or an ISO date-time; null if invalid. */
export function countdownTarget(value: string | undefined, now: Date): Date | null {
  if (!value) return null;
  const hm = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (hm) {
    const target = new Date(now);
    target.setHours(Number(hm[1]), Number(hm[2]), 0, 0);
    return target;
  }
  const date = new Date(value);
  return isNaN(date.getTime()) ? null : date;
}

/** Remaining time as "m:ss" / "h:mm:ss"; "0:00" once reached; "" without a target. */
export function countdownText(target: Date | null, now: Date): string {
  if (!target) return '';
  const total = Math.max(0, Math.ceil((target.getTime() - now.getTime()) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor(total / 60) % 60;
  const s = total % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
