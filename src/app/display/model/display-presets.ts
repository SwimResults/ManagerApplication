import {ColumnConfig, DisplayProfile, SceneConfig, StoredProfile} from './display-profile';

export const PRESET_ID_PREFIX = 'preset-';
export const DEFAULT_PRESET_ID = 'preset-classic-dark';

/** Every profile has these scenes; profiles can change their options and add custom scenes. */
export const STANDARD_SCENES: SceneConfig[] = [
  {id: 'live', type: 'live', enabled: true},
  {id: 'results', type: 'results', enabled: true},
  {id: 'nextHeat', type: 'nextHeat', enabled: true},
  {id: 'startList', type: 'startList', enabled: true},
  {id: 'break', type: 'break', enabled: true, title: 'Pause', showClock: true, showLogo: true, showNextEvent: true, align: 'center'},
  {id: 'message', type: 'message', enabled: true, title: '', body: '', align: 'center'},
  {id: 'logo', type: 'logo', enabled: true, showClock: true},
  {id: 'blank', type: 'blank', enabled: true},
];

const col = (id: ColumnConfig['id'], width: number, align: ColumnConfig['align'], extra: Partial<ColumnConfig> = {}): ColumnConfig =>
  ({id, width, align, visible: true, ...extra});

/** "Klassisch dunkel": the base of every profile; missing fields fall back to it. */
export const DEFAULT_PROFILE: DisplayProfile = {
  id: DEFAULT_PRESET_ID,
  name: 'Klassisch dunkel',
  canvas: {
    aspect: 'fill',
    safeArea: {top: 0, right: 0, bottom: 0, left: 0},
    scale: 1,
    minRows: 8,
    rowGap: 4,
    rotate: 0,
    reducedMotion: false,
  },
  theme: {
    background: '#0f0f0f',
    text: '#ffffff',
    mutedText: '#a0a0a0',
    accent: '#00d9ff',
    headerBackground: {gradient: 'linear-gradient(180deg, #1a1a1a 0%, #0f0f0f 100%)'},
    rowBackground: '#141414',
    rowAltBackground: '#191919',
    rowSeparator: '#232323',
    highlight: {first: '#ffd700', second: '#c0c0c0', third: '#cd7f32', finished: '#00ff88', running: '#ffff00', dq: '#ff4d4d'},
    font: {family: 'inter', weight: 500, nameWeight: 600, timeFamily: 'roboto-mono', uppercaseNames: false},
    fontScale: {header: 1, table: 1, footer: 1},
  },
  header: {
    visible: true,
    height: 12,
    left: ['eventNumber', 'eventName'],
    center: [],
    right: ['finalBadge', 'heatOfCount', 'runningTime', 'stateIndicator'],
    customText: '',
    finalBadgeText: 'FINALE',
  },
  footer: {visible: false, height: 6, items: ['nextHeat'], tickerText: '', sponsors: []},
  table: {
    columns: [
      col('lane', 0.6, 'center'),
      col('rank', 0.6, 'center', {showIn: ['results']}),
      col('name', 4, 'left'),
      col('style', 1.6, 'left'),
      col('team', 3, 'left'),
      col('meter', 1.2, 'right', {showIn: ['live']}),
      col('registrationTime', 1.8, 'right', {showIn: ['nextHeat', 'startList']}),
      col('time', 2, 'right', {showIn: ['live', 'results']}),
      col('points', 1, 'right', {showIn: ['results']}),
    ],
    emptyLanes: 'show',
    nameFormat: 'first last',
    teamFormat: 'short',
    showHeaderRow: false,
    splitDisplay: 'latest',
    finishFlash: true,
    reorderAnimation: true,
    textOverflow: 'shrink',
    splitColumns: 'auto',
    liveDiff: true,
  },
  time: {format: 'auto', decimal: ',', runningPrecision: 'tenths', diffSign: true},
  results: {sortKey: 'finalTime', ranking: 'onFinish', podium: true},
  automation: {
    autoResults: true,
    resultsSeconds: 15,
    autoNextHeat: true,
    nextHeatUntil: 'start',
    autoBreak: false,
    breakAfterMinutes: 10,
    finalOverrides: true,
  },
  finalOverrides: {theme: {accent: '#ffd700'}, title: 'FINALE'},
  scenes: STANDARD_SCENES,
  shortcuts: {F1: 'live', F2: 'results', F3: 'nextHeat', F4: 'break', F5: 'blank', F6: 'logo'},
};

/** Built-in, read-only presets ("Duplizieren" to edit). Partial: missing fields come from DEFAULT_PROFILE. */
export const PRESETS: StoredProfile[] = [
  {id: DEFAULT_PRESET_ID, name: 'Klassisch dunkel'},
  {
    id: 'preset-projector-light',
    name: 'Projektor hell',
    theme: {
      background: '#ffffff',
      text: '#101418',
      mutedText: '#4a5563',
      accent: '#0057b8',
      headerBackground: '#e8eef6',
      rowBackground: '#ffffff',
      rowAltBackground: '#eef2f7',
      rowSeparator: '#cfd7e3',
      highlight: {first: '#b8860b', second: '#6b7280', third: '#8b5a2b', finished: '#0a7d32', running: '#b45309', dq: '#c62828'},
      font: {weight: 600, nameWeight: 700},
    },
    finalOverrides: {theme: {accent: '#b8860b'}, title: 'FINALE'},
  },
  {
    id: 'preset-led-compact',
    name: 'LED-Wand kompakt',
    canvas: {safeArea: {top: 3, right: 3, bottom: 3, left: 3}, rowGap: 2, reducedMotion: true},
    theme: {
      background: '#000000',
      accent: '#ffcc00',
      headerBackground: '#000000',
      rowBackground: '#000000',
      rowAltBackground: '#000000',
      rowSeparator: '#000000',
      font: {family: 'barlow-condensed', weight: 700, nameWeight: 700, timeFamily: 'barlow-condensed', uppercaseNames: true},
    },
    header: {height: 14, left: ['eventNumber', 'eventName'], center: [], right: ['heatOfCount']},
    table: {
      columns: [col('lane', 0.7, 'center'), col('name', 5, 'left'), col('time', 2.5, 'right')],
      nameFormat: 'last',
      teamFormat: 'hidden',
      finishFlash: false,
      reorderAnimation: false,
      textOverflow: 'shrink',
    },
  },
  {
    id: 'preset-broadcast',
    name: 'Broadcast',
    theme: {
      background: {gradient: 'linear-gradient(135deg, #0b1d3a 0%, #13294b 60%, #0b1d3a 100%)'},
      mutedText: '#b8c4d6',
      accent: '#4fc3f7',
      headerBackground: 'rgba(255, 255, 255, 0.08)',
      rowBackground: 'rgba(255, 255, 255, 0.05)',
      rowAltBackground: 'rgba(255, 255, 255, 0.09)',
      rowSeparator: 'rgba(255, 255, 255, 0.12)',
      font: {family: 'roboto-condensed'},
    },
    header: {left: ['meetingLogo', 'eventNumber', 'eventName'], center: [], right: ['finalBadge', 'heatOfCount', 'clock']},
    footer: {visible: true, height: 6, items: ['ticker', 'liveUrl']},
    table: {
      columns: [
        col('lane', 0.6, 'center'),
        col('rank', 0.6, 'center', {showIn: ['live', 'results']}),
        col('name', 4, 'left'),
        col('style', 1.6, 'left'),
        col('team', 3, 'left'),
        col('time', 2, 'right'),
        col('diffToLeader', 1.6, 'right', {showIn: ['results']}),
        col('points', 1, 'right', {showIn: ['results']}),
      ],
    },
    results: {ranking: 'live'},
  },
  {
    id: 'preset-final',
    name: 'Finale',
    theme: {
      accent: '#d4af37',
      headerBackground: {gradient: 'linear-gradient(180deg, #3a2e0a 0%, #0f0f0f 100%)'},
      highlight: {first: '#d4af37'},
    },
    header: {left: ['finalBadge', 'eventNumber', 'eventName'], right: ['heatOfCount', 'runningTime', 'stateIndicator']},
    results: {podium: true},
    finalOverrides: {title: 'FINALE'},
  },
  {
    id: 'preset-kids',
    name: 'Kinderschwimmen',
    theme: {
      background: '#10213a',
      accent: '#ffb703',
      laneColors: ['#e63946', '#f4a261', '#e9c46a', '#2a9d8f', '#3a86ff', '#8338ec', '#ff006e', '#06d6a0', '#fb5607', '#8ac926'],
      font: {weight: 700, nameWeight: 800},
      fontScale: {table: 1.1},
    },
    table: {
      columns: [col('lane', 0.8, 'center'), col('name', 5, 'left'), col('finalTime', 2.2, 'right')],
      nameFormat: 'first',
      teamFormat: 'hidden',
    },
    scenes: [{id: 'break', type: 'break', enabled: true, title: 'Pause', subtitle: 'Gleich geht\'s weiter!', showClock: true, showLogo: true}],
  },
  {
    // Target-time race: whoever swims closest to their registration time wins. The difference counts live.
    id: 'preset-target-time',
    name: 'Meldezeit-Wettbewerb',
    table: {
      columns: [
        col('lane', 0.6, 'center'),
        col('rank', 0.6, 'center', {showIn: ['live', 'results']}),
        col('name', 4, 'left'),
        col('team', 2.6, 'left', {showIn: ['nextHeat', 'startList']}),
        col('registrationTime', 1.8, 'right'),
        col('time', 2, 'right', {showIn: ['live', 'results']}),
        col('diffToRegistration', 1.8, 'right', {showIn: ['live', 'results']}),
      ],
      liveDiff: true,
    },
    results: {sortKey: 'closestToRegistration', ranking: 'live', podium: true},
  },
  {
    id: 'preset-led-pixel-384',
    name: 'LED-Wand Pixel 384×192',
    canvas: {
      minRows: 8,
      rowGap: 0,
      reducedMotion: true,
      pixel: {enabled: true, width: 384, height: 192, x: 0, y: 0, integerScale: true},
    },
    theme: {
      background: '#000000',
      accent: '#ffcc00',
      headerBackground: '#000000',
      rowBackground: '#000000',
      rowAltBackground: '#000000',
      rowSeparator: '#000000',
      font: {family: 'pixel', weight: 400, nameWeight: 400, timeFamily: 'pixel', uppercaseNames: true},
    },
    header: {height: 16, left: ['eventNumber'], center: [], right: ['heatOfCount']},
    table: {
      columns: [col('lane', 1, 'center'), col('name', 5, 'left'), col('time', 3, 'right')],
      nameFormat: 'last',
      teamFormat: 'hidden',
      finishFlash: false,
      reorderAnimation: false,
      textOverflow: 'ellipsis',
    },
  },
];

export function isPresetId(id: string): boolean {
  return id.startsWith(PRESET_ID_PREFIX);
}
