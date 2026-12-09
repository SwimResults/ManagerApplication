# Plan: configurable live display (projector / LED wall)

Status: **implemented** (steps 0–8, 2026-11-29). Current behaviour and reference: [../display.md](../display.md); this plan keeps the decisions and deviations per step · Created 2026-11-29 · Repo: ManagerApplication (no backend change needed for v1)

Read first: [../../AGENTS.md](../../AGENTS.md), [../architecture.md](../architecture.md),
[../ipc-communication.md](../ipc-communication.md), [../design.md](../design.md) (design rules for the *control* UI;
the display itself has its own look, see below), [../feature-development.md](../feature-development.md).

## Goals

1. **Readable on any screen.** The display window (route `#/display`, opened with "Anzeige öffnen") scales to any
   resolution and aspect ratio (laptop projector, 4K TV, LED wall with odd ratios such as 3:1 or 1:1) and to
   4–10 lanes. Text stays as large as the space allows and is readable from far away.
2. **Complete data.** The display shows the full event name (distance, style, gender, extension, "Finale"), heat x/y,
   and the athletes (name, year, team, registration time) **from the SwimResults API**, also when the timing system
   sends no names (OMEGA, manual). Data the timing system sends (its own names) **overrides** the API data when it
   arrives.
3. **Results and next heat.** On the finish signal the list is **sorted** by a configurable value (result time by
   default; later difference to registration time, points). After a configurable time, the display shows the
   **next heat** (start list from the API) if one is known.
4. **Configurable.** A new settings page configures the display in detail (layout, columns, header/footer, colours,
   fonts, scaling, indicators, behaviour). Changes apply live. Configurations are saved, can be exported/imported as
   a file, and there are built-in example setups.
5. **Scenes.** Besides the live heat, the operator can switch to special screens: results, next heat / start list,
   break (message, countdown, clock), final, free message, logo, blank. Switching is one click (and a keyboard
   shortcut), and an automatic flow handles the usual live → results → next heat cycle.
6. **Ready for later data:** "difference to registration time" now, "points" later (from the API, not available yet).

## Starting point (before step 0; historical)

### Display window
- `main.js` `ipcMain.handle('window:create-display')` opens a `BrowserWindow` (1400×800, dark background), loads the
  app root and sets `location.hash = '#/display'` after load. No screen selection, no fullscreen, no profile.
- Route `display` → `WindowLiveTimingDisplayComponent` (`src/app/layout/window/window-live-timing-display/`) →
  `LiveTimingDisplayComponent` (`src/app/content/live-timing/live-timing-display/`). `AppComponent` hides the shell when
  the URL contains `/display`.
- `LiveTimingDisplayComponent` subscribes to `AlgeService.currentHeat` / `state` and renders: header (`{event} - {style}`,
  heat number, running time, state dot) and one row per competitor (lane, `first_name last_name`, team, `lapM`m,
  latest split). Fixed grid `8% 30% 22% 20% 20%`, font sizes `clamp(…vw…)`, rows flex to fill the height. Hard-coded dark
  colours in its SCSS (still uses `src/colors.scss`). It scales with height and lane count but not well with width,
  and shows only what the timing system sent.

### Timing data
- `TimingStateService` holds `CurrentHeatModel` (`event, heat, distance, laps, style, runningTime, competitors: Map<lane,
  Competitor>`; `Competitor`: `first_name, last_name, team, year?, lap, lapM, splits: Map<meter, time>`) and `State`
  (`NOT_RUNNING | READY | RUNNING`). Times are ALGE units (1/10000 s, see `core/function/manual-timing.functions.ts`).
- Sources: `AlgeService` (UDP, sends names/team/event/heat/distance/laps), `OmegaService` (serial; event/heat/lap
  numbers, no names), `ManualTimingService` (names from the API already).
- **Gotcha – data is wiped at the finish:** ALGE on `Ready` clears names *and* splits of all competitors before/while
  sending STOP (`alge.service.ts` ~line 73); OMEGA `finishHeat()` clears splits; manual keeps splits. A results
  screen therefore needs a **snapshot taken at the finish signal** (step 1).
- Multi-window sync: main process holds `sharedState.currentHeat` / `state`; renderers use the notify-then-query pattern
  (`alge:update-*`, `alge:state-changed:*`, `alge:get-*`). Every window runs its own Angular instance.
- The display window has **no current meeting and no login**: `CurrentMeetingService` is set by `HeaderComponent`, which
  is not rendered in display mode. So API enrichment must happen in the main window (decided below).

### API data available (via `@swimresults/angular`, app uses 0.1.2; 0.2.0 adds `LiveService`)
- Event: `EventService.getEventByMeetingAndNumber(meet, nr)` → `distance`, `relay_distance`, `style.name` (translate
  `COMMON.STYLE.<name>.NAME`), `gender` (`COMMON.GENDER.<g>.NAME`), `name_extension`, `final.{is_final,is_prelim,name}`,
  `part`. `getEventsByMeeting` for the event order.
- Starts: `StartService.getStartsByMeetingAndEventAndHeat(meet, event, heat)` / `…AndEvent` → per lane `athlete_name`
  (full name, "Vorname Nachname"; relays: team), `athlete_year`, `athlete_team_name`, `lane`, `heat` (with
  `start_estimation`, `start_delay_estimation`), `results` (`StartImpl.getTimeMilliseconds(ResultTypes.REGISTRATION)`
  = registration time; `LIVETIMING`, `RESULT_LIST`, `REACTION`), `disqualification`, `rank`.
- Heats: `HeatService.getEventHeatInfo(meet, event)` (`amount` = heat count), `getCurrentAndNextHeat(meet)`,
  `getHeatsByMeetingForEventList`.
- Meeting: `MeetingImpl` (`getFullSeriesNameWithYear()`, `layout.logo_url`, `layout.color_set`, `data.livetiming_url`,
  `location.lanes`, `location.first_lane`). Incidents: `MeetingService.getIncidentsByMeeting` (breaks with start/end).
- Live status (0.2.0 `LiveService.getLiveStatus`): server-side break/start/end messages, usable for the break scene.
- Points: **not available** yet. Design the column/sort key now, hide it while no lane has a value.

## Terms

- **Display window**: an Electron window showing `#/display/<profileId>` (projector, TV, LED wall). There can be several.
- **Profile**: one complete display configuration (look, layout, columns, scenes, automation). Each display window
  uses one profile. Built-in **presets** are read-only profiles to start from.
- **Scene**: what a display window shows right now: `live`, `results`, `nextHeat`, `startList`, `break`, `message`,
  `logo`, `blank`, plus user-defined custom scenes (based on `break`/`message`/`logo` with their own content and style).
- **Display model**: the merged, display-ready data (event, heat, lanes with names, times, ranks, next heat), built in
  the main window and shared with all display windows.

## Design

### Ownership and data flow

```
Main window (Angular)                                   main.js                    Display window(s)
TimingStateService ──┐                                                              (Angular, #/display/:profile)
  heatFinished$ ─────┤
API (event, starts,  ├─► DisplayDataService ─ display:update-model ─► sharedState ─► display:get-model
  heats, next heat) ─┘        builds DisplayModel                    .displayModel   DisplayRendererComponent
DisplaySceneService ───────── display:set-scene ───────────────────► .displayScene ─► (pure: model+config+scene)
DisplayConfigService ──────── display:set-config ──► display-config.json ──────────► display:config-changed
Settings page (editor + preview with demo data)
```

- **The main window builds the display model** (it has the meeting, the login and the timing sources). Display
  windows only render. Reasons: one set of API calls for any number of displays, no login in display windows, and
  later a remote display (WebSocket/HTTP from `main.js`) can reuse the same model.
- Same notify-then-query pattern as `alge:*` (see ipc-communication.md), with dedupe in `main.js`.
- In the browser (`npm run serve`, no Electron) the services fall back to in-memory/`localStorage`, so the settings
  page preview and `#/display?demo=…` work for development and screenshots.

### Display model

```ts
interface DisplayModel {
  version: number;                  // increments on every change (dedupe, debugging)
  meeting?: {name: string; logoUrl?: string; colors?: {primary?: string; secondary?: string}; liveUrl?: string};
  event?: DisplayEvent;             // current event (API + timing fallback)
  heat: {number: number; count?: number; plannedStart?: string};
  phase: 'idle' | 'ready' | 'running' | 'finished';
  runningTime: number;              // ALGE units, -1 = none
  lanes: DisplayLane[];             // one per pool lane (firstLane … firstLane+laneCount-1), empty lanes included
  laneCount: number; firstLane: number;
  result?: {finishedAt: string; sortKey: SortKey; lanes: DisplayLane[]};  // snapshot at finish, sorted
  next?: {event: DisplayEvent; heat: {number: number; count?: number; plannedStart?: string}; lanes: DisplayLane[]};
  meetingStatus?: {type: string; text?: string; until?: string};          // break info (LiveService / incidents)
}
interface DisplayEvent {number: number; distance: number; relayDistance?: string; style: string; gender?: string;
  extension?: string; isFinal: boolean; isPrelim: boolean; finalName?: string; fullName: string}  // fullName pre-formatted (translated)
interface DisplayLane {
  lane: number; empty: boolean;
  name: string; firstName?: string; lastName?: string; year?: number; team?: string;
  registrationTime?: number;        // ALGE units
  splits: {meter: number; time: number}[]; currentMeter: number; lap: number;
  lastSplit?: number; finalTime?: number; finished: boolean;
  rank?: number; diffToRegistration?: number; diffToLeader?: number; points?: number;
  status?: 'dq' | 'dns' | 'dnf';
  source: {name: 'api' | 'timing' | 'none'};
}
```

Conversions from ALGE units to ms happen only in formatting helpers. Keep the model JSON-serialisable (no `Map`s).

### Merging API and timing data (DisplayDataService)

- Key: `(meeting, event, heat)`. When the timing state's event or heat number changes, load
  `getStartsByMeetingAndEventAndHeat` + the event (cached per event) + heat count (`getEventHeatInfo`, cached).
  Ignore responses for a key that is no longer current.
- Per lane, field by field: **timing value wins if non-empty** (name, team, year), otherwise API. Configurable:
  `nameSource: 'timingFirst' (default) | 'apiFirst' | 'apiOnly' | 'timingOnly'`. Timing names arriving after the API
  data replace them immediately; when the heat changes, timing overrides are dropped.
- Event name: API when available (full name, translated, "Finale"/`final.name`), else the timing system's `style`
  string and distance.
- Lanes: pool lanes from `meeting.location.lanes/first_lane` (default 1–8), plus any lane that has a start or timing
  data. Empty lanes stay as rows (configurable: show / hide / compact).
- Registration time from `ResultTypes.REGISTRATION`; `diffToRegistration = finalTime − registrationTime`.
- Meeting without selection or API errors: show timing data only, never block the display.

### Finish signal, snapshot and sorting

- Add `heatFinished$` (or `finishHeat(snapshot)`) to `TimingStateService`. ALGE (`Ready` branch), OMEGA
  (`finishHeat`) and manual (`finish`) emit a **deep copy of the heat before clearing anything**. Also emit
  `heatStarted$` on the start signal. Unit-test that the ALGE parser emits the snapshot with names and splits intact.
- On `heatFinished$`, DisplayDataService builds `model.result`: lanes with `finalTime` = time at the race distance (or
  the last split if a lane never reached it; mark as not finished), sorted by the profile's `sortKey`:
  `finalTime` (default) | `diffToRegistration` | `points` (later) | `lane`. Order: valid values ascending (points
  descending), then lanes without value (DNF/no time), then DQ, then empty lanes (or hidden). Ties share a rank.
- Optional live ranking while running (`ranking: 'onFinish' (default) | 'live'`): rank lanes as they finish; the rest
  stays in lane order.
- Pure function `sortAndRank(lanes, key, options)` in `src/app/display/display-sort.functions.ts` with unit tests
  (ties, DQ, missing times, points descending, empty lanes).

### Next heat

- Next heat = same event `heat + 1` if `heat < count`, else the first heat of the next event in event order
  (`getEventsByMeeting`, skip events without starts); cross-check with `getCurrentAndNextHeat` when the meeting is
  `RUNNING`. Load its starts once the current heat starts (prefetch) so it is ready at the finish.
- Shown by the scene engine after the results (below). When the timing system reports the next heat (new
  event/heat numbers or a start signal), switch back to `live` automatically.

### Scenes and automation (DisplaySceneService, main window)

- Scene state per display window profile: `{active: SceneId, mode: 'auto' | 'manual', since: string}` shared via
  `display:set-scene` / `display:scene-changed`. Manual selection pins a scene until the operator returns to auto.
- Auto flow (configurable per profile, defaults in brackets):
  `live` → finish → `results` for N seconds [15] → `nextHeat` if known [on], for M seconds or until the next start
  [until start] → `live` on start/new heat. Optional: `break` automatically when the live status says break, or when
  no heat started for X minutes [off].
- Final: when `event.isFinal`, apply the profile's **final overrides** (e.g. gold accent, "FINALE" header, other
  background) to `live`/`results` [on, if the profile defines overrides].
- Built-in scene types:
  - `live` – current heat table.
  - `results` – snapshot table sorted, with rank column and podium highlight.
  - `nextHeat` / `startList` – next heat start list (lane, name, year, team, registration time), header "Nächster Lauf".
  - `break` – big title ("Pause"), subtitle, optional countdown to a time (from live status/incident or entered),
    clock, meeting logo, next event info.
  - `message` – free text (title + body), size/alignment.
  - `logo` – meeting logo / custom image + optional clock.
  - `blank` – black (or background colour) screen.
  - Custom scenes: user-defined copies of `break`/`message`/`logo` with own texts, images and colours
    (e.g. "Siegerehrung um 12:00", "Einschwimmen", sponsor slide).
- Control UI: a compact **display control bar** (scene buttons, auto/manual toggle, current scene, open/close
  display windows) on the new display page and as a small panel on the ALGE/OMEGA/manual pages. Keyboard shortcuts in
  the main window and the display window (F1 live, F2 results, F3 next heat, F4 break, F5 blank, F6 logo, Esc = auto;
  configurable).

### Configuration format

- Stored by `main.js` in `display-config.json` in `app.getPath('userData')` (not `settings.json`, it is large):
  `{format: 'swimresults-display', version: 1, profiles: Profile[], defaultProfileId, windows: WindowAssignment[]}`.
- Export/import: one profile or all, file extension **`.srdisplay`** (JSON, same envelope, `profiles` array). Images
  (logo, background) are embedded as data URLs on export (size limit, e.g. 2 MB per image), referenced by path/URL
  otherwise. Import validates (`format`, `version`), migrates older versions (`migrateDisplayConfig(v)`), assigns new
  ids on conflict, and reports unknown keys instead of failing.
- Profile (all fields optional except id/name; missing fields fall back to the defaults of the default preset):

```ts
interface DisplayProfile {
  id: string; name: string; basedOn?: string;          // preset id
  canvas: {aspect: 'fill' | '16:9' | '4:3' | '21:9' | '3:1' | '1:1' | 'custom'; customRatio?: number;
           safeArea: {top: number; right: number; bottom: number; left: number};  // % overscan margins
           scale: number;                               // global multiplier (e.g. 1.2 on small screens)
           minRows: number;                             // reserve rows so 4 and 10 lanes look balanced (default = lane count)
           rowGap: number; rotate?: 0 | 90 | 180 | 270};
  theme: {background: Fill; text: string; mutedText: string; accent: string; headerBackground: Fill;
          rowBackground: string; rowAltBackground?: string; rowSeparator?: string; laneColors?: string[]; // per lane index
          highlight: {first: string; second: string; third: string; finished: string; running: string; dq: string};
          font: {family: FontId; weight: number; nameWeight: number; timeFamily?: FontId; uppercaseNames: boolean};
          fontScale: {header: number; table: number; footer: number}};
  header: {visible: boolean; height: number;           // % of canvas height
           left: HeaderItem[]; center: HeaderItem[]; right: HeaderItem[]};
  // HeaderItem: 'eventNumber' | 'eventName' | 'heat' | 'heatOfCount' | 'runningTime' | 'clock' | 'meetingName' |
  //             'meetingLogo' | 'stateIndicator' | 'finalBadge' | 'customText'
  footer: {visible: boolean; height: number; items: FooterItem[]};
  // FooterItem: 'nextHeat' | 'ticker' (scrolling custom text) | 'sponsors' (rotating images) | 'liveUrl' | 'qrCode' | 'clock'
  table: {columns: ColumnConfig[]; emptyLanes: 'show' | 'hide' | 'dim'; nameFormat: NameFormat;
          teamFormat: 'full' | 'short' | 'hidden'; showHeaderRow: boolean;
          splitDisplay: 'latest' | 'latestWithMeter' | 'all';     // 'all' only sensible on wide screens
          finishFlash: boolean; reorderAnimation: boolean; textOverflow: 'shrink' | 'ellipsis'};
  // ColumnConfig: {id: ColumnId; width: number /* fr */; align: 'left'|'center'|'right'; visible: boolean;
  //               label?: string; showIn?: SceneId[]}
  // ColumnId: 'lane' | 'rank' | 'name' | 'year' | 'team' | 'registrationTime' | 'meter' | 'lap' | 'lastSplit' |
  //           'finalTime' | 'time' (last split while running, final when finished) | 'diffToRegistration' |
  //           'diffToLeader' | 'points' | 'status'
  // NameFormat: 'first last' | 'last, first' | 'LAST first' | 'f. last' | 'last'
  time: {format: 'auto' | 'm:ss,hh' | 'ss,hh'; decimal: ',' | '.'; runningPrecision: 'tenths' | 'hundredths';
         diffSign: boolean};
  results: {sortKey: SortKey; ranking: 'onFinish' | 'live'; podium: boolean; showSeconds: number};
  automation: {autoResults: boolean; resultsSeconds: number; autoNextHeat: boolean;
               nextHeatUntil: 'start' | number; autoBreak: boolean; finalOverrides: boolean};
  finalOverrides?: Partial<Pick<DisplayProfile, 'theme' | 'header'>> & {title?: string};
  scenes: SceneConfig[];   // custom scenes + per-scene options for built-in ones
  shortcuts?: Record<string, SceneId>;
}
type Fill = string | {gradient: string} | {image: string; fit: 'cover' | 'contain'; dim: number};
```

### Layout and scaling engine (DisplayRendererComponent)

- One pure component `sr-display-renderer` with inputs `profile`, `model`, `scene`; used by the display window and by the
  settings preview (inside a scaled frame with the chosen aspect ratio). No services injected except formatting.
- **Size from the canvas, not the viewport:** the renderer is a CSS container (`container-type: size`); all sizes use
  container units (`cqh`, `cqw`) so the preview and the real window behave the same.
- **Rows:** `rowHeight = tableHeight / max(laneCount, minRows)`; base font = `rowHeight × 0.55 × profile.scale ×
  fontScale.table`, capped by width so the widest columns fit. Set as CSS variables (`--row-h`, `--fs`) computed in TS
  from `ResizeObserver` (simple and predictable) or with pure CSS `calc()` on container units.
- **Columns:** CSS grid from `table.columns` (`fr` widths, alignment); hidden/empty columns collapse (e.g. points when no
  lane has points, rank before the finish).
- **Text fitting:** names never wrap; `textOverflow: 'shrink'` scales a cell's text down to fit (measure once per
  change, not per frame) – the default for LED walls; else ellipsis.
- **Aspect ratios:** `fill` uses the whole window; fixed ratios letterbox with the background. Very wide walls (≥ 2.5:1)
  may use a two-column table layout when lanes ≥ 8 (option `table.splitColumns: auto | 1 | 2`).
- **Readability defaults:** tabular numbers, mono or tabular font for times, high contrast, lane numbers in coloured
  blocks, no thin fonts below a size threshold, minimal motion option (no animations).
- Running time ticks locally between model updates? No – keep using the shared `runningTime`; it updates ~5–10×/s.
- **Fonts must work offline** (pools often have no internet): bundle a few open fonts via `@fontsource/*` (e.g.
  Inter, Roboto Condensed, Barlow Condensed, Oswald, Roboto Mono) plus "System". Add a note on the Material Symbols icon
  font, which is still loaded from Google (separate fix, optional in step 7).

### Pixel mode for LED walls

Some LED walls are driven as a small fixed-resolution screen (e.g. 384×192, 512×256, 768×384), often inside a larger
desktop or via a video processor. Smooth scaling and anti-aliased thin fonts look blurry or unreadable there.

- Profile option `canvas.pixel: {enabled: boolean; width: number; height: number; x: number; y: number;
  integerScale: boolean}`: the renderer draws into an exact `width×height` px area at offset `x,y` in the window
  (or the window is sized/positioned to it, see step 7), no container-based scaling, no sub-pixel layout.
- Font sizes snap to whole pixels; row height = `floor(height / rows)`; leftover pixels go to the header/footer.
- Pixel fonts: offer at least one bitmap-style font that stays sharp at small sizes (e.g. a bundled pixel/LED font
  with an open licence) next to bold condensed fonts; `-webkit-font-smoothing: none` and `image-rendering: pixelated`
  for images in pixel mode.
- Simplified content: fewer columns by default (lane, short name, time), no animations, no gradients, no
  thin separators (1 px lines only if they hit whole pixels).
- Preset **LED-Wand Pixel 384×192** using it. The settings preview shows the pixel area 1:1 and zoomed (integer zoom).
- Screenshot checks at 384×192, 512×256 and 768×384 with 4, 8 and 10 lanes.

### Presets (built in, read-only, "Duplizieren" to edit)

1. **Klassisch dunkel** – today's look improved: dark background, cyan accent, lane, name, team, time. Default.
2. **Projektor hell** – light background, dark text, strong colours; for daylight halls and weak projectors.
3. **LED-Wand kompakt** – black, very large: lane, name (last name), time; no team; text shrink; safe area 3 %.
4. **Broadcast** – lower-contrast panels, meeting logo, clock, rank + diff to leader, ticker footer.
5. **Finale** – gold accent, "FINALE" header, podium highlight; good as `finalOverrides` template.
6. **Kinderschwimmen** – big lane colours, first names, no times while running (only final), friendly break screen.
7. **LED-Wand Pixel 384×192** – pixel mode (see above), lane + short name + time, bitmap-style font.

Each preset includes the standard scenes (live, results, next heat, break "Pause", logo, blank).

### Settings page ("Anzeige")

Route `display-setup` (declare before `""`), sidebar entry "Anzeige" (icon `tv`) in all view modes; advanced options
(colours per lane, custom CSS-like fine tuning, shortcuts) collapsed by default. Built with the app's design system
(docs/design.md): left column editor, right column live preview.

- **Top bar:** profile select, Neu / Duplizieren / Umbenennen / Löschen, Export / Import, "Als Standard", undo of the
  last change (keep a small history), reset to preset.
- **Display control:** open display window (choose screen from `screen.getAllDisplays()`, fullscreen, profile), list
  of open display windows with their scene, scene buttons, auto/manual.
- **Preview:** the renderer in a frame with selectable aspect ratio and lane count (4/6/8/10), scene selector, and demo
  data (static sample heat, or "Rennen simulieren" which plays a heat with splits and a finish so sorting/results/next
  heat can be checked without hardware).
- **Editor tabs:** Allgemein (name, canvas, scale, safe area, rows) · Kopf- & Fußzeile (items per slot, heights) ·
  Tabelle (columns: add/remove/reorder by drag, width, alignment, label, per-scene visibility; name/team format; empty
  lanes; splits) · Farben & Schrift (theme, lane colours, highlights, fonts, uppercase, font scales) · Ergebnisse &
  Ablauf (sort key, ranking, podium, automation timings, final overrides) · Szenen (custom scenes: type, texts,
  image, countdown target, colours) · Tastenkürzel.
- Changes are applied immediately (debounced ~150 ms) to the profile and to all display windows using it.
- All strings via ngx-translate (`DISPLAY.*` keys, de + en).

### IPC (main.js) – add to the table in architecture.md

| Channel | Kind | Purpose |
| --- | --- | --- |
| `display:get-config` / `display:set-config` | handle | read / write the whole config (validated, persisted to `display-config.json`) |
| `display:config-changed` | main → renderer | after a set; windows re-read |
| `display:update-model` | on | main window pushes the `DisplayModel` (dedupe by `version`) |
| `display:get-model`, `display:model-changed` | handle / main → renderer | notify-then-query, as `alge:*` |
| `display:set-scene`, `display:get-scene`, `display:scene-changed` | handle / main → renderer | scene per window or profile |
| `display:export`, `display:import` | handle | save/open dialogs for `.srdisplay` |
| `display:list-screens` | handle | `screen.getAllDisplays()` (id, label, bounds, scale factor) |
| `window:create-display` | handle (extend) | options `{profileId, screenId, fullscreen}`; loads `#/display/<profileId>` |
| `display:list-windows`, `display:close-window` | handle | manage open display windows |

## Implementation steps

Each step is one PR into `develop` (branch `feature/display-<n>-…`), builds (`npx ng build --configuration
development`) and keeps the existing display working until step 4 replaces it. Update docs in the same PR when
behaviour changes.

### Step 0 — Groundwork ✅ (2026-11-29)

Done: `npm run test:ci` (Karma, headless Chrome) compiles and passes (77 specs). `src/test.ts` is the Karma entry
point and provides HTTP (testing backend), router, ngx-translate, OAuth and the SwimResults API config for every spec,
so new specs only add what is specific to them. The unused `ReportDialogService` was removed, scaffold specs fixed (the
event page also no longer crashes before a meeting with `data` is loaded). `@swimresults/angular` is 0.2.0 and
`@swimresults/api` 0.6.0 (`LiveService` available). `src/app/display/` is created with its first files in step 1/2
(no empty placeholder folders).

Original scope:
- Fix the broken test build (`npm test` doesn't compile: wrong `app.routes` import in `event-view.component.spec.ts`,
  missing report dialog import in `report-dialog.service.ts`; see architecture.md "Known technical debt"), so the new
  pure functions can have real unit tests. Make `ng test --watch=false --browsers=ChromeHeadless` pass (delete or fix
  broken scaffold specs).
- Create `src/app/display/` (feature folder: `model/`, `service/`, `functions/`, `renderer/`, `scenes/`, `settings/`).
- Bump `@swimresults/angular` to 0.2.0 (for `LiveService`) if nothing breaks.

### Step 1 — Finish snapshot and start events ✅ (2026-11-29)

Done: `TimingStateService.heatStarted` / `heatFinished` (no `$`, like the existing `currentHeat`/`state`) emit a
`HeatEvent {heat, at, source: 'alge' | 'omega' | 'manual'}` with a deep copy (`cloneCurrentHeat`). Sources call
`emitHeatStarted()` / `emitHeatFinished()`: ALGE on the first `RunningTime ≥ 0` and on `Ready` (before clearing),
OMEGA in `beginHeat()` / `finishHeat()` (OSM6 and UNT4), manual in `start()` / `finish()`. A finish is emitted only if
a heat ran (state `RUNNING` or splits present), so a `Ready` without a race or a repeated ready frame gives no empty
result; ALGE `RunningTime -1` before `Ready` still yields the snapshot. Note: OMEGA keys `splits` by **lap**, ALGE and
manual by **metre** – step 2 must normalise this (`lapM` is set for all). Events are local to the window that parses
the source (serial messages reach every window, so display windows' `OmegaService` emits too); `DisplayDataService`
must only subscribe in the main window. Specs: `timing-state`, `alge` (UDP lines), `omega` (OSM6 sample), `manual-timing`.

Original scope:
- `TimingStateService`: `heatStarted$`, `heatFinished$` (deep-copied `CurrentHeatModel` + timestamp). Emit from ALGE
  (`RunningTime` start, `Ready` – **before** clearing), OMEGA (`beginHeat`, `finishHeat` – before clearing), manual.
- Unit tests with ALGE UDP sample lines and the OSM6 sample (`docs/protocols/samples/`).

### Step 2 — Display model and data service ✅ (2026-11-29)

Done: `src/app/display/` with `model/display-model.ts` (types as designed; `DisplayResult` also carries `event`/`heat`,
`DisplayEvent` a `source`), pure functions with specs: `functions/display-model.functions.ts` (`buildDisplayModel`,
`buildDisplayLanes`, API conversion `toDisplayEvent`/`toDisplayStart`/`toDisplayMeeting`, `nextHeatInEvent`,
`eventsAfter`, `raceDistanceOf`), `functions/display-sort.functions.ts` (`sortAndRank`),
`functions/display-format.functions.ts` (`formatDisplayName` for all `NameFormat`s, `formatDisplayTime`, `timeDiff`,
`nanosecondsToAlge` – API result times are **nanoseconds**). `DisplayDataService` (started in `AppComponent`, skipped
in Electron display windows; `window:create-display` now loads `/#/display` directly so that check works from the
start), `DisplayModelService` + IPC `display:update-model` / `get-model` / `model-changed`. The old display renders
the model (full event name, heat x/y, API names, result order with rank after the finish).
Checked against api-dev (IDFP26, event 1 heat 1): names/teams/years/registration times from the API, "50m Rücken
weiblich", heat 1/5, next heat 2 prefetched, finish sorted and ranked.

Details/deviations:
- OMEGA splits are now keyed by **metres** (lap × `lapIntervalMeters`) like ALGE/manual, also in the live view.
- Stale timing names: on an event/heat change, timing names unchanged from the previous heat are ignored until they
  change (ALGE sends the heat number before the new names).
- Lane is finished when it has a split at the race distance (timing distance, else API distance; for the finish
  snapshot also the furthest split, since OMEGA sends no distance). `finalTime` is only set for finished lanes.
- DQ/DNS/DNF from `start.disqualification.type` (`DNS`/`DNF`, anything else = DQ). Points from `start.points`.
- `meetingStatus` (break) and the `getCurrentAndNextHeat` cross-check are left for step 5.
- Build options (`nameSource`, `sortKey`, `ranking`) are `DisplayDataService.options` until profiles exist (step 3).

Original scope:
- `DisplayModel` types, `sortAndRank()`, name formatting, diff helpers, `buildDisplayModel(timing, api, options)` as pure
  functions with unit tests (merge precedence, empty lanes, missing API, timing overrides, sorting cases).
- `DisplayDataService` (main window only, guarded by "not display mode"): reacts to timing state, meeting, finish
  snapshot; loads event/starts/heat count/next heat with caching and stale-response protection; prefetch next heat.
- IPC `display:update-model` / `get-model` / `model-changed` in `main.js` + `DisplayModelService` in the renderer
  (browser fallback: in-memory).
- Temporary: show the model in the existing display (event full name, names from API) to prove the data path.

### Step 3 — Config model, defaults, presets, persistence ✅ (2026-11-29)

Done: `model/display-profile.ts` (types + allowed values as constants), `model/display-presets.ts` (`DEFAULT_PROFILE` =
"Klassisch dunkel", `STANDARD_SCENES`, 7 presets as partial profiles), `functions/display-config.functions.ts`
(`resolveProfile` with final overrides, `deepMerge`, schema-based `sanitizeProfile`, `validateDisplayConfig`,
`migrateDisplayConfig` with a `DISPLAY_MIGRATIONS` table, `createExportEnvelope`, `importProfiles`,
`duplicateProfile`, `uniqueName`), `service/display-config.service.ts` (load/save, profile management,
export/import; browser: `localStorage`). `main.js`: `display-config.json` (atomic write), `display:get-config` /
`set-config` / `config-changed`, `display:export` / `display:import` (dialogs, `.srdisplay`, local images embedded
as data URLs up to 2 MB). `DisplayDataService` takes `nameSource` from the config. Specs for all of it (159 total).
The IPC handlers were not run in Electron yet (needs the GUI); the renderer side is tested in the browser fallback.

Details/deviations from the design above:
- Validation and migration run in the renderer (TypeScript, tested); `main.js` only checks the envelope.
- `nameSource` is **global** in the config (the model is built once for all displays), not per profile. Sort key and
  ranking stay per profile; the renderer re-sorts `model.result.lanes` with `sortAndRank()` (step 4).
- `results.showSeconds` dropped (same as `automation.resultsSeconds`); added `automation.breakAfterMinutes` (auto
  break), `canvas.reducedMotion`, `table.splitColumns`, `header.customText` / `header.finalBadgeText`
  (`finalOverrides.title` sets it), `footer.tickerText` / `footer.sponsors`, name format `first` (Kinderschwimmen).
- Stored scenes merge by id with the base scenes (built-in options), unknown ids with a `type` are custom scenes.
  Arrays (columns, header items) replace the base's array.
- Preset ids start with `preset-` and cannot be saved, renamed or deleted; exporting a preset writes a profile
  `basedOn` it. Import assigns new ids/names on conflict and drops unknown `basedOn` with a warning.

Original scope:
- `DisplayProfile` types, `DEFAULT_PROFILE`, presets, `resolveProfile(profile)` (fill defaults, apply final overrides),
  `validateDisplayConfig`, `migrateDisplayConfig`, export/import envelope. Unit tests.
- `main.js`: `display-config.json`, `display:get-config` / `set-config` / `config-changed`, `display:export` /
  `display:import` (dialogs, `.srdisplay` filter). `DisplayConfigService` in the renderer (browser: `localStorage`).

### Step 4 — New renderer and scenes ✅ (2026-11-29)

Done: `renderer/display-renderer.component` (`sr-display-renderer`: canvas, header slots, footer, scene switch),
`renderer/display-table.component` (rows, 1 or 2 tables, FLIP reorder + finish flash via Web Animations, off with
reduced motion / pixel mode / `prefers-reduced-motion`), `renderer/display-panel.component` (break with countdown,
clock, logo, next event; message; logo), `renderer/fit-text.ts` (shrink to 50 % then ellipsis), pure
`functions/display-render.functions.ts` (canvas box incl. rotation and pixel mode, layout, `sceneTable`,
`visibleColumns`, `cellText`, fills, fonts, lane colours, clock/countdown), `functions/display-demo.functions.ts`,
`window/display-window.component` (routes `display`, `display/:profileId`, demo query). Fonts bundled with
`@fontsource-variable/{inter,roboto-condensed,oswald,roboto-mono}`, `@fontsource/barlow-condensed` and
`@fontsource/silkscreen` (pixel font), all OFL. Old `LiveTimingDisplayComponent` / `WindowLiveTimingDisplayComponent`
removed. Specs: render functions, demo, renderer component (184 total).

Visual check: 255 headless-Chrome screenshots (all presets × 1280×720, 1920×1080, 3840×2160, 1024×768, 2880×960,
1080×1080 × 4/8/10 lanes × live/results, plus next heat, break and final per preset; pixel preset at 384×192,
512×256, 768×384) with an automatic check (no row outside the canvas, no cut text). Result: no overflow; the only
ellipsis is a long club name ("Aquatics Prague No1") on 4:3/1:1 screens after shrinking to 50 %. Found and fixed on
the way: numbers shrinking in narrow columns (now `em` minimums), DQ shown in the finished colour and with a gap to
the leader, empty footers, header font not capped by width, `firstLane` 0 treated as unset in `buildDisplayModel`.

Details/deviations:
- Renderer sizes come from TS (ResizeObserver → CSS variables), panels use container units (`cqh`/`cqw`).
- `integerScale` (pixel mode) is not used by the window (always 1:1 at x/y); it is meant for the settings preview zoom.
- Footer `qrCode` shows the live URL as text (no QR library yet).
- Default team format is now `short` ("Schwimmverein Zwickau e.V." → "SV Zwickau").
- `DisplayResult` carries `eventInfo` / `heatCount`, so the results header shows the finished heat's event even after
  the timing system switched to the next heat.
- Until step 5 the scene is `?scene=` or `results` while the phase is `finished`.
- Lane 0 pools: `buildDisplayModel` supports `firstLane: 0`, but `DisplayDataService` still treats the API's
  `first_lane: 0` as unset (like the manual timing page), since the API cannot tell "0" from "not set".

Original scope:
- `sr-display-renderer` with container-based scaling, column grid, header/footer slots, text fitting, lane colours,
  highlights, animations (FLIP reorder, finish flash, reduced-motion option), bundled fonts.
- Scene components: live, results, nextHeat/startList, break (countdown, clock), message, logo, blank, custom.
- Route `display/:profileId` (+ keep `display` → default profile); `#/display?demo=<preset>&lanes=8&scene=results`
  renders demo data in the browser for development and screenshots.
- Replace `LiveTimingDisplayComponent`; remove its old SCSS and the last uses of `src/colors.scss` there.
- **Visual check** (headless Chrome screenshots, see Verification) at 1280×720, 1920×1080, 3840×2160, 1024×768
  (4:3), 2880×960 (3:1), 1080×1080, each with 4, 8 and 10 lanes, for every preset and the main scenes.
- Pixel mode (`canvas.pixel`, see "Pixel mode for LED walls") with its preset; checks at 384×192, 512×256, 768×384.

### Step 5 — Scene engine, automation, control ✅ (2026-11-29)

Done: pure `functions/display-scene.functions.ts` (`autoScene`, `currentScene`, `sceneForKey`, `selectableScenes`,
`sceneLabel`, `shortcutFor`), `service/display-scene.service.ts` (manual pins per profile; IPC `display:set-scene` /
`display:get-scenes` / `display:scene-changed`, kept in `sharedState.displayScenes`, not persisted),
`control/display-control.component` (`sr-display-control`: open display, profile select (not in `compact`), mode
badge + current scene + seconds left, Automatik toggle, one button per enabled scene with its key; F-keys/Esc in the
main window while shown) on the ALGE, OMEGA and manual pages (replaces their "Anzeige öffnen" header buttons). Display
window: scene from the engine (ticks every second), shortcut keys, `?scene=` still forces one. Model: `timeline`
(`startedAt` / `finishedAt` / `heatSetAt`) and `meetingStatus` from `LiveService.getLiveStatus` (polled every 30 s
while a meeting is selected); the break panel shows the organiser's message and counts down to `starts_at`.
Specs for all of it (201 total). Checked in the browser (light/dark); not yet in Electron with two windows.

Details/deviations:
- **No scene state machine in the main window:** the automatic scene is a pure function of model + profile + clock,
  computed in each window (so it also works per profile and needs no timers in `main.js`). Only manual pins are
  shared. Scene state is **per profile**, not per window (windows with the same profile show the same scene).
- Auto flow after a finish: results while `elapsed < resultsSeconds`; then next heat only while the timing system
  still shows the finished heat (once it shows the next heat, `live` is that heat's start list); a start signal ends
  the flow. Disabled scenes are skipped. Auto break: live status `BREAK`, or `breakAfterMinutes` since the last
  start/finish/heat change.
- Final overrides were already applied by the display window in step 4.
- Main-window shortcuts only work while a page with the control panel is open; Esc is ignored while a dialog/menu
  overlay is open.
- The `getCurrentAndNextHeat` cross-check for the next heat was dropped: event order + heat counts are enough, and
  the two orders could disagree.

Original scope:
- `DisplaySceneService` (main window): state machine for auto flow (results N s → next heat → live on start/new heat),
  final overrides, auto break; manual override; per-window scene state via IPC.
- Display control bar (component) on the new page and as a compact panel on the ALGE/OMEGA/manual pages; keyboard
  shortcuts in main and display windows.

### Step 6 — Settings page ✅ (2026-11-29)

Done: route `display-setup` (lazy-loaded, 70 kB chunk), sidebar entry "Anzeige" (icon `tv`, all view modes),
`settings/display-settings.component` (profile select, Neu / Duplizieren / Löschen (inline confirmation) /
Als Standard / Exportieren / Alle exportieren / Importieren (browser: file input), undo (20 steps), reset to preset,
7 editor tabs as planned, display control preselected with the edited profile), `settings/display-preview.component`
(frame ratio, lanes 4/6/8/10, scene or automatic, phase, final; "Rennen simulieren" = `simulateRace()` time lapse
through start, splits, finish, results and next heat; pixel profiles 1:1 × integer zoom), field components
`sr-color-field` (picker + text), `sr-fill-field` (colour/gradient/image), `sr-item-list` (header/footer items).
Pure helpers: `diffProfile` / `baseProfileOf` (store only the differences to the preset; round-trip tested for all
presets), `setIn`, `applyFinalOverrides`, `simulateRace`. All strings in `DISPLAY.SETTINGS.*` (de, en).
Specs (215 total); checked in the browser (every tab, light/dark, pixel preview, simulation).

Details/deviations:
- Renaming is the "Name" field in the Allgemein tab (no separate button); delete asks inline ("Wirklich löschen?").
- The global name source sits in "Ergebnisse & Ablauf" → "Daten" and stays editable while a preset is shown.
- `isDisplayUrl()` replaces the `includes('/display')` checks (AppComponent shell, `isDisplayWindow`), which would
  have matched `/display-setup`.
- A column keeps at least one scene in "Zeigen in" (an empty list means "all scenes"); hiding uses its checkbox.
- The pixel preview is zoomed with a CSS transform, so text stays smooth rather than blocky; the real window draws
  1:1.
- Undo history is per selected profile and lost when switching profiles or leaving the page.

Original scope:
- Route, sidebar entry, editor tabs, preview with aspect/lane/scene selectors, demo race simulator, profile management,
  export/import, reset, small undo history. Live apply (debounced).

### Step 7 — Multiple windows and screens ✅ (2026-11-29)

Done: `main.js` `window:create-display` with options `{profileId, screenId, fullscreen, title, pixel}` (windowed,
fullscreen — simple fullscreen on macOS —, or pixel window: frameless, exact size at x/y on the screen, always on
top), `displayWindows` registry, `display:list-screens` / `list-windows` / `close-window` / `set-window-profile` /
`identify-screens`, `display:windows-changed` / `screens-changed` broadcasts (screen plugged in/out), display windows
close with the main window, theme updates skip display windows by registry (the old `includes('#/display')` check also
matched `#/display-setup`). Renderer: pure `functions/display-window.functions.ts` (suggested screen, one assignment
per screen, what to restore), `service/display-window.service.ts`, control panel with screen select, fullscreen,
open, "Bildschirme zeigen", "Zuletzt verwendete öffnen (n)" and the list of open windows (switch profile, close;
compact: open + list). Display window: `?pixelWindow=1` draws the pixel area at 0,0; pointer hidden after 2 s.
Material Symbols bundled via `material-symbols` (Apache-2.0, 5.4 MB font served locally; the Google Fonts link is
gone). `ElectronService.openDisplayWindow` removed. Specs (223 total, the IPC path with a fake `ipcRenderer`).

Not run in Electron here (needs the GUI and real screens): please check opening on a second screen, fullscreen,
a pixel window, switching profiles and "Bildschirme zeigen".

Details/deviations:
- "Remember the last assignment per screen" = preselect profile/fullscreen for a screen and the restore button;
  displays are not reopened automatically at app start.
- Switching a pixel window (or to a pixel profile) closes and reopens the window, since size/position change.
- Fullscreen is left with the window menu / OS shortcut or by closing it from the control panel (Esc is the
  "automatic" scene key).

Original scope:
- `window:create-display` options (screen, fullscreen/kiosk, profile), `display:list-screens`, window list/close,
  remember the last assignment per screen. For pixel-mode profiles: frameless window at the exact pixel size and
  position (`x`, `y` on the chosen screen), always on top, cursor hidden. Optional: bundle the Material Symbols icon font for offline use.

### Step 8 — Docs and cleanup ✅ (2026-11-29)

Done: [docs/display.md](../display.md) (terms, code map, data flow, scenes, rendering, config format reference with all
fields, presets, IPC, windows, how-tos for columns/header items/scenes/fields/presets, testing, limitations).
architecture.md (display part condensed to a summary + link, routes, routing checklist with `isDisplayUrl`),
ipc-communication.md (display channels table), feature-development.md (view modes, display recipes),
docs/README.md, README (feature list), AGENTS.md (links, display folder, rules). Removed the unused
`WindowDisplayLayoutComponent` scaffold. Workspace docs (meta repo `docs/architecture.md`, `docs/repos.md`) list the
Manager's display and its `live/meet/:m` call.

Original scope:
- New `docs/display.md` (concepts, config format reference, presets, IPC, how to add a column or scene).
- Update architecture.md (routes, IPC table, data flow), ipc-communication.md (display channels), feature-development.md
  (display page), README (feature list), AGENTS.md (read-on-demand link). Mark this plan as implemented.

## Verification

- Unit tests for all pure functions (merge, sort/rank, formatting, config validation/migration, next-heat selection).
- Browser screenshots without Electron: run `npx ng serve --configuration test --port 4299` (api-dev, CORS allows
  localhost) and drive headless Chrome over the DevTools protocol (Node ≥ 22 has `WebSocket`; launch Chrome with
  `--headless=new --remote-debugging-port=<p> --window-size=W,H`, `Page.navigate`, `Runtime.evaluate`,
  `Page.captureScreenshot`). Set `localStorage.currentMeeting` (e.g. `IDFP26` on api-dev, 40 starts in event 1) and
  reload before testing API enrichment. The demo route covers the renderer without API.
- Manual test in Electron: ALGE (UDP test sender or recorded packets), OMEGA (OSM6 sample), manual timing page
  (start, splits, finish → results sorted → next heat after N s → live on next start), two display windows with
  different profiles, export/import round trip, app restart keeps config.

## Decisions (defaults chosen; change before starting if needed)

1. Display model is built in the **main window** and shared via `main.js`; display windows only render.
2. **Timing data overrides API data** field by field when non-empty (`nameSource: 'timingFirst'`), configurable.
3. Config in `display-config.json` (userData); export format `.srdisplay` (JSON, `format: 'swimresults-display'`,
   `version: 1`).
4. Changes apply **live** to open display windows (no reopen needed).
5. Auto flow defaults: results 15 s, then next heat until the next start; final overrides on; auto break off.
6. Sorting on finish by final time; DNF/no time, then DQ, last; ties share a rank. Points column/sort key exists but is
   hidden until data exists.
7. Fonts are bundled (offline). The display keeps its own dark-first look; it does not use the control UI's tokens.
8. Settings page "Anzeige" is visible in all view modes.
9. Results order is the heat only; no age-group ranks.
10. No backend change for v1. Points, award ceremony (top 3 per age group via
   `getStartsByMeetingAndEventAsResults`) and remote displays (browser on another machine via `main.js` HTTP/WebSocket)
   are follow-ups.

## Answered questions (2026-11-29)

- Results show **only the order within the heat** (no age-group ranks).
- `timingFirst` stays the default, also for OMEGA setups.
- **Yes, LED walls with fixed pixel sizes exist** (e.g. 384×192): the renderer needs a pixel mode, see
  "Pixel mode for LED walls" and step 4.
