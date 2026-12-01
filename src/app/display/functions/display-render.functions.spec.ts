import {
  aspectRatio, cellText, clockText, computeCanvasBox, computeLayout, countdownTarget, countdownText, fillCss, findScene,
  fontStack, footerHasContent, formatProfileTime, gridTemplate, imageUrl, laneColor, sceneTable, shortTeamName, visibleColumns
} from './display-render.functions';
import {resolveProfile} from './display-config.functions';
import {createDemoModel} from './display-demo.functions';
import {DEFAULT_PROFILE, PRESETS} from '../model/display-presets';
import {DisplayLane} from '../model/display-model';
import {DisplayProfile} from '../model/display-profile';

const preset = (id: string) => resolveProfile(PRESETS.find(p => p.id === id)!);
const withCanvas = (canvas: Partial<DisplayProfile['canvas']>): DisplayProfile =>
  ({...DEFAULT_PROFILE, canvas: {...DEFAULT_PROFILE.canvas, ...canvas}});

function lane(extra: Partial<DisplayLane> = {}): DisplayLane {
  return {lane: 3, empty: false, name: 'Anna Müller', firstName: 'Anna', lastName: 'Müller', splits: [], currentMeter: 0,
    lap: 0, finished: false, source: {name: 'api'}, ...extra};
}

describe('display render functions', () => {
  describe('computeCanvasBox', () => {
    it('fills the viewport', () => {
      expect(computeCanvasBox(1920, 1080, DEFAULT_PROFILE)).toEqual(jasmine.objectContaining(
        {x: 0, y: 0, width: 1920, height: 1080, logicalWidth: 1920, logicalHeight: 1080, pixel: false}));
    });

    it('letterboxes fixed ratios', () => {
      const box = computeCanvasBox(1920, 1080, withCanvas({aspect: '4:3'}));
      expect(box.width).toBe(1440);
      expect(box.height).toBe(1080);
      expect(box.x).toBe(240);
      const wide = computeCanvasBox(1000, 1000, withCanvas({aspect: '3:1'}));
      expect([wide.width, Math.round(wide.height), Math.round(wide.y)]).toEqual([1000, 333, 333]);
      expect(aspectRatio(withCanvas({aspect: 'custom', customRatio: 2}))).toBe(2);
    });

    it('swaps the logical size for 90° rotation', () => {
      const box = computeCanvasBox(1080, 1920, withCanvas({rotate: 90, aspect: '16:9'}));
      expect([box.width, box.height]).toEqual([1080, 1920]);
      expect([box.logicalWidth, box.logicalHeight]).toEqual([1920, 1080]);
    });

    it('uses the exact pixel area in pixel mode', () => {
      const box = computeCanvasBox(1920, 1080, preset('preset-led-pixel-384'));
      expect(box).toEqual(jasmine.objectContaining({x: 0, y: 0, width: 384, height: 192, pixel: true}));
    });
  });

  describe('computeLayout', () => {
    const columns = DEFAULT_PROFILE.table.columns.filter(c => ['lane', 'name', 'team', 'time'].includes(c.id));

    it('reserves minRows and derives the font from the row height', () => {
      const four = computeLayout(1920, 1080, DEFAULT_PROFILE, 4, columns);
      const eight = computeLayout(1920, 1080, DEFAULT_PROFILE, 8, columns);
      const ten = computeLayout(1920, 1080, DEFAULT_PROFILE, 10, columns);
      expect(four.rowHeight).toBe(eight.rowHeight);          // minRows 8
      expect(ten.rowHeight).toBeLessThan(eight.rowHeight);
      expect(eight.headerHeight).toBeCloseTo(1080 * 0.12);
      expect(eight.fontSize).toBeGreaterThan(30);
      expect(eight.fontSize).toBeLessThan(eight.rowHeight);
    });

    it('caps the font by the width on narrow screens', () => {
      const square = computeLayout(1080, 1080, DEFAULT_PROFILE, 8, columns);
      const wide = computeLayout(1920, 1080, DEFAULT_PROFILE, 8, columns);
      expect(square.fontSize).toBeLessThan(wide.fontSize);
    });

    it('splits into two tables on very wide screens', () => {
      const layout = computeLayout(2880, 960, DEFAULT_PROFILE, 10, columns);
      expect(layout.tableColumns).toBe(2);
      expect(layout.rowsPerTable).toBe(5);
      expect(computeLayout(1920, 1080, DEFAULT_PROFILE, 10, columns).tableColumns).toBe(1);
    });

    it('uses whole pixels in pixel mode and gives leftovers to the header', () => {
      const profile = preset('preset-led-pixel-384');
      const layout = computeLayout(384, 192, profile, 8, profile.table.columns);
      expect(Number.isInteger(layout.rowHeight)).toBeTrue();
      expect(Number.isInteger(layout.fontSize)).toBeTrue();
      expect(layout.headerHeight + layout.rowHeight * layout.rowsPerTable).toBe(192);
    });
  });

  describe('scenes', () => {
    it('finds scenes and falls back to live', () => {
      expect(findScene(DEFAULT_PROFILE, 'break').type).toBe('break');
      expect(findScene(DEFAULT_PROFILE, 'nope').id).toBe('live');
    });

    it('sorts results with the profile sort key and uses the result event', () => {
      const model = createDemoModel({phase: 'finished'});
      const table = sceneTable(model, DEFAULT_PROFILE, 'results');
      expect(table.rows[0].rank).toBe(1);
      expect(table.rows.map(r => r.rank).filter(r => r).length).toBeGreaterThan(5);
      expect(table.caption).toBe('DISPLAY.SCENE.RESULTS');
      const byLane = sceneTable(model, {...DEFAULT_PROFILE, results: {...DEFAULT_PROFILE.results, sortKey: 'lane'}}, 'results');
      expect(byLane.rows.map(r => r.lane)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    });

    it('shows the next heat or an empty text', () => {
      const model = createDemoModel();
      expect(sceneTable(model, DEFAULT_PROFILE, 'nextHeat').heat!.number).toBe(3);
      expect(sceneTable({...model, next: undefined}, DEFAULT_PROFILE, 'nextHeat').emptyText).toBe('DISPLAY.NO_NEXT_HEAT');
    });

    it('ranks live when the profile says so and hides empty lanes', () => {
      const model = createDemoModel({lanes: 10, phase: 'running'});
      const live = sceneTable(model, {...DEFAULT_PROFILE, results: {...DEFAULT_PROFILE.results, ranking: 'live'}}, 'live');
      expect(live.rows.some(r => r.rank === 1)).toBeTrue();
      const hidden = sceneTable(model, {...DEFAULT_PROFILE, table: {...DEFAULT_PROFILE.table, emptyLanes: 'hide'}}, 'live');
      expect(hidden.rows.length).toBe(9);
    });

    it('counts the difference to the registration time live while running', () => {
      const lanes = [
        lane({lane: 1, registrationTime: 300000}),
        lane({lane: 2, registrationTime: 200000}),
        lane({lane: 3, registrationTime: 250000, finished: true, finalTime: 245000, diffToRegistration: -5000}),
        lane({lane: 4}),
        lane({lane: 5, empty: true, name: ''}),
      ];
      const model = {...createDemoModel({phase: 'running'}), lanes, runningTime: 212300};
      const profile = preset('preset-target-time');
      const live = sceneTable(model, profile, 'live');
      expect(live.rows.map(r => r.liveDiffToRegistration)).toEqual([-87700, 12300, undefined, undefined, undefined]);
      expect(live.rows.map(r => cellText(r, 'diffToRegistration', profile))).toEqual(['-8,7', '+1,2', '-0,50', '', '']);
      // live ranking uses the profile's sort key: only the finished lane has a rank so far
      expect(live.rows.map(r => r.rank)).toEqual([undefined, undefined, 1, undefined, undefined]);
      expect(visibleColumns(profile, 'live', live.rows).map(c => c.id)).toContain('diffToRegistration');

      const off = {...profile, table: {...profile.table, liveDiff: false}};
      expect(sceneTable(model, off, 'live').rows[0].liveDiffToRegistration).toBeUndefined();
      expect(sceneTable({...model, phase: 'finished'}, profile, 'live').rows[0].liveDiffToRegistration).toBeUndefined();
    });

    it('sorts the target-time results by closeness to the registration time', () => {
      const table = sceneTable(createDemoModel({phase: 'finished'}), preset('preset-target-time'), 'results');
      const diffs = table.rows.filter(r => r.rank).map(r => Math.abs(r.diffToRegistration!));
      expect(diffs.length).toBeGreaterThan(1);
      expect(diffs).toEqual([...diffs].sort((a, b) => a - b));
    });

    it('collapses empty columns and respects showIn', () => {
      const model = createDemoModel({phase: 'running'});
      const live = visibleColumns(DEFAULT_PROFILE, 'live', model.lanes).map(c => c.id);
      expect(live).toEqual(['lane', 'name', 'team', 'meter', 'time']);
      const results = visibleColumns(DEFAULT_PROFILE, 'results', sceneTable(createDemoModel({phase: 'finished'}), DEFAULT_PROFILE, 'results').rows);
      expect(results.map(c => c.id)).toEqual(['lane', 'rank', 'name', 'team', 'time', 'points']);
      // without points (e.g. an event only known from the timing system) the column collapses
      const noPoints = sceneTable(createDemoModel({phase: 'finished'}), DEFAULT_PROFILE, 'results').rows.map(r => ({...r, points: undefined}));
      expect(visibleColumns(DEFAULT_PROFILE, 'results', noPoints).map(c => c.id)).toEqual(['lane', 'rank', 'name', 'team', 'time']);
      const next = visibleColumns(DEFAULT_PROFILE, 'nextHeat', model.next!.lanes).map(c => c.id);
      expect(next).toEqual(['lane', 'name', 'team', 'registrationTime']);
      expect(gridTemplate(DEFAULT_PROFILE.table.columns.slice(0, 3))).toBe('minmax(2em, 0.6fr) minmax(2.2em, 0.6fr) minmax(0, 4fr)');
    });
  });

  describe('cell texts', () => {
    it('formats each column', () => {
      const l = lane({rank: 2, year: 2012, team: 'Schwimmverein Zwickau e.V.', registrationTime: 623400, currentMeter: 50,
        lap: 1, lastSplit: 283400, splits: [{meter: 50, time: 283400}], points: 512});
      expect(cellText(l, 'lane', DEFAULT_PROFILE)).toBe('3');
      expect(cellText(l, 'rank', DEFAULT_PROFILE)).toBe('2.');
      expect(cellText(l, 'name', DEFAULT_PROFILE)).toBe('Anna Müller');
      expect(cellText(l, 'name', preset('preset-led-compact'))).toBe('Müller');
      expect(cellText(l, 'team', {...DEFAULT_PROFILE, table: {...DEFAULT_PROFILE.table, teamFormat: 'short'}})).toBe('SV Zwickau');
      expect(cellText(l, 'registrationTime', DEFAULT_PROFILE)).toBe('1:02,34');
      expect(cellText(l, 'meter', DEFAULT_PROFILE)).toBe('50m');
      expect(cellText(l, 'time', DEFAULT_PROFILE)).toBe('28,34');
      expect(cellText(l, 'time', {...DEFAULT_PROFILE, table: {...DEFAULT_PROFILE.table, splitDisplay: 'latestWithMeter'}})).toBe('50m  28,34');
      expect(cellText(l, 'finalTime', DEFAULT_PROFILE)).toBe('');
      expect(cellText(l, 'points', DEFAULT_PROFILE)).toBe('512');
      expect(cellText(l, 'style', DEFAULT_PROFILE)).toBe('');
      expect(cellText({...l, style: 'Rücken'}, 'style', DEFAULT_PROFILE)).toBe('Rücken');
    });

    it('shows the style column only when a lane has its own style', () => {
      const rows = [lane({}), lane({lane: 4})];
      expect(visibleColumns(DEFAULT_PROFILE, 'live', rows).map(c => c.id)).not.toContain('style');
      rows[1] = {...rows[1], styleKey: 'BACKSTROKE', style: 'Rücken'};
      expect(visibleColumns(DEFAULT_PROFILE, 'live', rows).map(c => c.id)).toContain('style');
    });

    it('shows final times, differences and status', () => {
      const done = lane({finished: true, finalTime: 612300, lastSplit: 612300, diffToRegistration: -11100, diffToLeader: 13900});
      expect(cellText(done, 'time', DEFAULT_PROFILE)).toBe('1:01,23');
      expect(cellText(done, 'diffToRegistration', DEFAULT_PROFILE)).toBe('-1,11');
      expect(cellText(done, 'diffToLeader', DEFAULT_PROFILE)).toBe('+1,39');
      expect(cellText({...done, diffToLeader: 0}, 'diffToLeader', DEFAULT_PROFILE)).toBe('');
      expect(cellText({...done, status: 'dq'}, 'time', DEFAULT_PROFILE)).toBe('DQ');
      expect(cellText({...done, empty: true}, 'name', DEFAULT_PROFILE)).toBe('');
      expect(formatProfileTime(612345, {...DEFAULT_PROFILE, time: {...DEFAULT_PROFILE.time, decimal: '.'}}, 'running')).toBe('1:01.2');
    });

    it('shortens team names', () => {
      expect(shortTeamName('Schwimmclub Magdeburg e. V.')).toBe('SC Magdeburg');
      expect(shortTeamName('Dresdner SC 1898')).toBe('Dresdner SC 1898');
    });
  });

  it('hides footers without content', () => {
    const model = createDemoModel();
    const footer = (items: DisplayProfile['footer']['items']) => ({...DEFAULT_PROFILE, footer: {...DEFAULT_PROFILE.footer, visible: true, items}});
    expect(footerHasContent(footer(['ticker', 'liveUrl']), model)).toBeFalse();
    expect(footerHasContent(footer(['nextHeat']), model)).toBeTrue();
    expect(footerHasContent(footer(['nextHeat']), {...model, next: undefined})).toBeFalse();
    expect(footerHasContent({...footer(['clock']), footer: {...DEFAULT_PROFILE.footer, visible: false, items: ['clock']}}, model)).toBeFalse();
  });

  describe('look', () => {
    it('builds CSS backgrounds and fonts', () => {
      expect(fillCss('#000')).toBe('#000');
      expect(fillCss({gradient: 'linear-gradient(red, blue)'})).toBe('linear-gradient(red, blue)');
      expect(fillCss({image: '/Users/x/bg.png', fit: 'contain', dim: 0.5}))
        .toBe('linear-gradient(rgba(0,0,0,0.5), rgba(0,0,0,0.5)), url("file:///Users/x/bg.png") center / contain no-repeat');
      expect(imageUrl('C:\\Bilder\\logo.png')).toBe('file:///C:/Bilder/logo.png');
      expect(imageUrl('https://x/logo.png')).toBe('https://x/logo.png');
      expect(fontStack('pixel')).toContain('Silkscreen');
      expect(fontStack(undefined)).toContain('system-ui');
    });

    it('cycles lane colours from the first lane', () => {
      const kids = preset('preset-kids');
      expect(laneColor(1, kids, 1)).toBe(kids.theme.laneColors![0]);
      expect(laneColor(11, kids, 1)).toBe(kids.theme.laneColors![0]);
      expect(laneColor(0, kids, 0)).toBe(kids.theme.laneColors![0]);
      expect(laneColor(1, DEFAULT_PROFILE, 1)).toBeUndefined();
    });
  });

  it('formats clock and countdown', () => {
    const now = new Date(2026, 10, 29, 11, 58, 30);
    expect(clockText(now)).toBe('11:58');
    const target = countdownTarget('12:00', now)!;
    expect(countdownText(target, now)).toBe('1:30');
    expect(countdownText(countdownTarget('11:00', now), now)).toBe('0:00');
    expect(countdownText(countdownTarget('2026-11-29T14:00:00', now), now)).toBe('2:01:30');
    expect(countdownTarget('soon', now)).toBeNull();
    expect(countdownText(null, now)).toBe('');
  });
});
