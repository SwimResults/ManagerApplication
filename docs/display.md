# Live display (projector, TV, LED wall)

Last reviewed: 2026-12-07

The display shows the running heat, results, the next heat and break screens on any number of extra windows
(projector, TV, LED wall). Every window uses a **profile** that sets the look, the layout and the automatic flow;
operators edit profiles on the **Anzeige** page (`#/display-setup`). This doc is the reference for working on it.
The design history (decisions, deviations per step) is in [plans/display.md](plans/display.md).

## Terms

| Term | Meaning |
| --- | --- |
| Display window | Electron window showing `#/display/<profileId>`. Any number, each on a screen, windowed, fullscreen or as a pixel window. |
| Profile | Complete display configuration (`DisplayProfile`). Stored **partially** (`StoredProfile`): only what differs from the preset it is `basedOn`. |
| Preset | Built-in, read-only profile (id `preset-*`), see [Presets](#presets). Duplicate one to edit it. |
| Scene | What a window shows: `live`, `results`, `nextHeat`, `startList`, `break`, `message`, `logo`, `blank`, or a custom scene (a copy of `break`/`message`/`logo` with its own texts and colours). |
| Display model | `DisplayModel`: the merged, display-ready data (event, heat, lanes, result, next heat, timeline, break status). Plain JSON, built once in the main window. |
| Pin | A scene chosen by the operator for a profile. Without a pin the scene follows the automatic flow. |

## Code map

All code is in [`src/app/display/`](../src/app/display/). Pure functions hold the logic and have unit tests;
services and components are thin.

| Folder / file | Contents |
| --- | --- |
| `model/display-model.ts` | `DisplayModel`, `DisplayLane`, `DisplayEvent`, `DisplayResult`, `DisplayTimeline`, … |
| `model/display-profile.ts` | `DisplayProfile`, `StoredProfile`, `DisplayConfig`, export envelope, allowed values (`COLUMN_IDS`, `HEADER_ITEMS`, …) |
| `model/display-presets.ts` | `DEFAULT_PROFILE` ("Klassisch dunkel"), `STANDARD_SCENES`, `PRESETS` |
| `functions/display-model.functions.ts` | `buildDisplayModel`, `buildDisplayLanes` (merge API + timing), API conversion, next-heat helpers |
| `functions/display-sort.functions.ts` | `sortAndRank` |
| `core/points/points.functions.ts` (shared) | World Aquatics points: table lookup (`baseTimeTableFor`, `baseTimeOf`), `worldAquaticsPoints`, `withStyle` (a start's own style) |
| `core/points/points-base-times.ts` (shared) | World Aquatics base times per course, season and gender |
| `functions/display-format.functions.ts` | names (`formatDisplayName`), times (`formatDisplayTime`), `nanosecondsToAlge` |
| `functions/display-config.functions.ts` | `resolveProfile`, `applyFinalOverrides`, `diffProfile`, `setIn`, schema validation, `migrateDisplayConfig`, export/import |
| `functions/display-scene.functions.ts` | `autoScene`, `currentScene`, shortcut keys |
| `functions/display-render.functions.ts` | canvas box, layout metrics, rows/columns per scene, cell texts, fills, fonts, countdown |
| `functions/display-store.functions.ts` | the local file `display-config.json` (version 2): profile sets per meeting, sync state, windows; `parseDisplayStore` (incl. migration from version 1), effective config of a meeting |
| `functions/display-window.functions.ts` | suggested screen, remembered assignment per screen |
| `functions/display-demo.functions.ts` | demo heat (`createDemoModel`) and time-lapse race (`simulateRace`) |
| `service/display-data.service.ts` | builds the model in the main window (timing, finish snapshot, API, live status) |
| `service/display-model.service.ts` | model sync between windows |
| `service/display-config.service.ts` | load/save/validate the config, profile management, export/import |
| `service/display-scene.service.ts` | manual pins, shared between windows |
| `service/display-window.service.ts` | screens, open/close/switch display windows |
| `renderer/` | `sr-display-renderer` (frame, header, footer), `sr-display-table`, `sr-display-panel` (break/message/logo), `fit-text.ts` |
| `window/display-window.component.ts` | route component of a display window (profile, scene, keys, demo mode) |
| `control/display-control.component.ts` | `sr-display-control`: scene buttons, windows (on the timing pages and the settings page) |
| `settings/` | the **Anzeige** page: editor, preview (`sr-display-preview`), field components |
| `display.scss` | display styles (`srd-` classes, colours from the profile) and the bundled fonts; global, see below |

Timing sources emit `TimingStateService.heatStarted` / `heatFinished` (deep copy of the heat, taken **before** ALGE
clears names and splits); see [architecture.md](architecture.md#live-timing-data-flow).

## Data flow

```
Main window                                                main.js                Display windows
TimingStateService (heat, state, heatStarted/Finished) ─┐                         (#/display/<profile>)
CurrentMeetingService ──────────────────────────────────┤
API: events, starts per heat, heat counts, live status ─┼─► DisplayDataService
DisplayConfigService (nameSource) ──────────────────────┘    buildDisplayModel()
                                                              │ display:update-model
                                                              ▼
                                                       sharedState.displayModel ─► display:model-changed
                                                                                    → display:get-model
DisplaySceneService pins ─────── display:set-scene ──► sharedState.displayScenes ─► display:scene-changed
DisplayConfigService ─────────── display:set-config ─► display-config.json ───────► display:config-changed
```

- **Only the main window builds the model** (it has the meeting, the login and the timing sources). `AppComponent`
  starts `DisplayDataService`; it does nothing in an Electron display window (`isDisplayWindow()`, URL `#/display…`).
  Display windows only render. In the browser without Electron everything stays in one tab (in memory).
- **API data** is cached per meeting: event (`getEventByMeetingAndNumber`, also the whole list for the event order),
  start list per heat (`getStartsByMeetingAndEventAndHeat`), heat count per event (`getEventHeatInfo`). A response
  that arrives after a meeting change is dropped. The **live status** (`LiveService.getLiveStatus`) is polled every
  30 s for the break scene. No meeting or API errors → the model has timing data only. The start list of the timing
  state's current heat is also published as `currentStarts`, for the names in the live table of the main window.
- **Merge per lane** (`buildDisplayLanes`): name, team and year come from timing or API by `config.nameSource`
  (`timingFirst` default, `apiFirst`, `apiOnly`, `timingOnly`), field by field. Timing names left over from the
  previous heat are ignored until they change (ALGE sends the new heat number before the new names; OMEGA sends no
  names and clears leftover ones, so its lanes take the start list). The result of the finish snapshot ignores
  the same names as the live lanes did. Lanes:
  `first_lane`…`first_lane + lanes − 1` of the meeting's location (default 1–8; `0` from the API counts as unset),
  plus any lane with data. Splits are keyed by **metres** for all sources.
- **Finish:** a lane is finished when it has a split at the race distance (timing distance, else API distance; for
  the finish snapshot also the furthest split, since OMEGA sends no distance). `model.result` is built from the
  snapshot, sorted with `sortAndRank` (valid values, then no time/DNS/DNF, then DQ, then empty lanes; ties share a
  rank) and kept until the next start. DQ/DNS/DNF lanes get no differences.
- **Live difference to the registration time** is not in the shared model: `sceneTable()` computes
  `liveDiffToRegistration = model.runningTime − registrationTime` for the live scene while `phase` is `running`
  (`table.liveDiff`), for lanes that are not finished and have a registration time. It updates with the running time
  (every 200 ms from OMEGA/manual).
- **Own style per start:** a start can swim another style than its event (`Start.style`, set on the event page with
  "Lagen je Start" or by start list rules). `toDisplayStart` carries it as `styleKey` + short name (`DISPLAY.STYLE.*`,
  else `COMMON.STYLE.*.NAME`); the lane shows it in the `style` column and its points use that style.
- **Points** (World Aquatics, formerly FINA): `buildDisplayLanes` sets `points` for finished lanes without a status:
  `P = 1000 · (B / T)³`, truncated, with T the final time in hundredths and B the base time for course
  (the meeting's `course`, LCM/SCM; no course → no points), gender, distance and style (the start's own style, else
  the event's; relays: `relay_distance` "4x50" + style, mixed gender only for relays). The table is the one valid on the meeting's start date (else the newest before it, else the oldest). Only
  events from the API have points: the timing system sends no style/gender keys. Events without a base time (25 m,
  100 IM on long course, other strokes) get none; the column collapses. Points from the API (`start.points`) win.
- **Next heat:** same event `heat + 1` while heats are left, else heat 1 of the next event (by number) that has heats.
  Its start list is loaded as soon as the current heat is known.
- **Times** are ALGE units (1/10000 s) everywhere; API result times are nanoseconds (`nanosecondsToAlge`).
- The model is published only when it changed (JSON compare); `version` increases with every publish.

## Scenes and the automatic flow

Every window computes its scene itself with `currentScene(model, profile, pin, now)`, so no timers are needed in
`main.js` and all windows of a profile agree. Only pins are shared (`DisplaySceneService`, per **profile** id, not
persisted).

| Situation | Scene (defaults in brackets) |
| --- | --- |
| Heat running | `live` |
| After the finish, for `automation.resultsSeconds` [15] | `results` (if `autoResults`) |
| Then, while the timing system still shows the finished heat | `nextHeat` until the next start, or for `nextHeatUntil` seconds (if `autoNextHeat` and the next heat is known) |
| Timing system shows the next heat | `live` (= that heat's start list) |
| `autoBreak` [off] and live status `BREAK`, or `breakAfterMinutes` [10] without start/finish/heat change | `break` |
| Anything else | `live` |

Disabled scenes are skipped. For finals (`event.isFinal`), `live` and `results` use the profile with
`applyFinalOverrides` (theme, header, badge text) if `automation.finalOverrides` is on.

**Keys:** `profile.shortcuts` (default F1 live, F2 results, F3 next heat, F4 break, F5 blank, F6 logo), **Esc** =
back to automatic. They work in display windows and in the main window while an `sr-display-control` is shown, not
while typing in a field or with a dialog open.

## Rendering

`sr-display-renderer` takes `profile` (resolved), `model` and `scene`; it injects no services, so the settings
preview and the display window draw the same. Sizes come from its own box (ResizeObserver → CSS variables):

1. **Canvas** (`computeCanvasBox`): the whole box (`aspect: 'fill'`) or the largest box with the profile's aspect
   ratio (letterboxed in black); rotation swaps width and height; **pixel mode** draws exactly
   `pixel.width × pixel.height` px at `pixel.x/y`.
2. **Layout** (`computeLayout`): safe area, header/footer height in % of the canvas, row height =
   body / max(rows, `minRows`), table font from the row height but capped so the columns' typical texts fit the width;
   very wide screens (≥ 2.5:1, ≥ 8 lanes) get two tables side by side. Pixel mode uses whole pixels and gives leftover
   pixels to the header.
3. **Columns** (`visibleColumns`): profile columns shown in this scene (`showIn`), minus collapsible columns with no
   value in any row (rank, year, team, own style, registration time, differences, points, status). Numbers have a minimum
   width in `em`, name and team give way. Texts that don't fit shrink down to 50 % (`fit-text.ts`), then "…".
4. **Look:** all colours and fonts come from the profile as CSS variables on `.srd-canvas`. The display never uses the
   app's design tokens (it is not themed light/dark).

`display.scss` is a **global** stylesheet (in `angular.json`), because the renderer, table and panels share it and
it is larger than the component style budget. Fonts are bundled for offline use: `@fontsource-variable/inter`,
`roboto-condensed`, `oswald`, `roboto-mono`, `@fontsource/barlow-condensed`, `@fontsource/silkscreen` (pixel font),
all OFL.

**Demo route** (works in the browser, no data needed):
`#/display?demo=<profileId>&lanes=8&scene=results&phase=finished&final=1&styles=1`
(`phase`: `ready` | `running` | `finished`; without `scene` the automatic flow decides; `styles=1`: every lane swims
its own style).

## Configuration format

Stored by `main.js` in `display-config.json` in `app.getPath('userData')` (browser: `localStorage.displayConfig`).
Since file version 2 the **profiles belong to the meeting** and are synced with the server; which window runs on
which screen stays on the PC ([`display-store.functions.ts`](../src/app/display/functions/display-store.functions.ts)):

```jsonc
{
  "format": "swimresults-display",
  "version": 2,
  "meetings": {
    "BMSWS24": {                                  // a profile set per meet_id
      "profiles": [ /* StoredProfile[]: user profiles only, presets are built in */ ],
      "defaultProfileId": "preset-classic-dark",  // a user profile or a preset
      "nameSource": "timingFirst"                 // timingFirst | apiFirst | apiOnly | timingOnly (all displays)
    }
  },
  "sync": {"BMSWS24": {"serverVersion": 3, "dirty": false, "lastSyncedAt": "…"}},
  "currentMeeting": "BMSWS24",                    // written by the main window; display windows follow it
  "unassigned": { /* profile set from before version 2, see below */ },
  "windows": [ {"screenId": 2779098405, "profileId": "p-…", "fullscreen": true} ]  // last profile per screen
}
```

- **Effective config:** `DisplayConfigService.config`/`configValue` stay a single `DisplayConfig`
  (`{format, version: 1, profiles, defaultProfileId, nameSource, windows}`): the current meeting's profile set plus the
  PC's windows. Renderer, settings page and windows work with it as before; `save()` writes the set back to the
  current meeting (and marks it for upload) and the windows to the PC.
- **Meeting change:** `followCurrentMeeting()` (main window, started in `AppComponent`) writes `currentMeeting`; the
  other windows re-read the file on `display:config-changed`. Without a selected meeting the last one's profiles are
  shown. A window whose `profileId` is not in the current meeting renders the meeting's default profile (the
  assignment keeps its id and works again after switching back).
- **Server:** settings kind `display` with data `{format, version: 1, profiles, defaultProfileId, nameSource}` (the
  `.srdisplay` profile set, without windows), see
  [architecture.md, Meeting settings sync](architecture.md#meeting-settings-sync). Before an upload, local image paths
  (`file://`, absolute) are embedded as data URLs (`display:embed-images`, same as the export, ≤ 2 MB each; larger
  ones stay paths and are listed in the sync badge's tooltip). The Anzeige page shows the sync badge, the conflict
  notice and, without a selected meeting, a hint that profiles belong to a meeting.
- **Migration from version 1** (one profile set per PC): the profiles become `unassigned`, the windows stay. A meeting
  without own profiles shows them; they become its profiles when it is uploaded (the server had none for it) or
  changed (then `unassigned` is cleared). If the server already has profiles for that meeting, the server wins and
  the Anzeige page offers "Alte Profile exportieren" (afterwards `unassigned` is removed).
- `.srdisplay` export and import keep the version 1 profile-set format; an import adds the profiles to the current
  meeting.

A stored profile has `id`, `name`, optional `basedOn` (preset id) and only the fields that differ.
`resolveProfile()` = `DEFAULT_PROFILE` ← preset ← stored fields (objects merge, arrays replace; `scenes` merge by
`id`). `diffProfile()` is the inverse used by the editor. All fields:

| Field | Type / values | Default (Klassisch dunkel) |
| --- | --- | --- |
| `canvas.aspect` | `fill` `16:9` `4:3` `21:9` `3:1` `1:1` `custom` (+ `customRatio`) | `fill` |
| `canvas.safeArea.{top,right,bottom,left}` | % of the canvas (overscan) | 0 |
| `canvas.scale` | multiplier for all fonts | 1 |
| `canvas.minRows` | rows reserved (4 and 10 lanes look balanced) | 8 |
| `canvas.rowGap` | % of the row height | 4 |
| `canvas.rotate` | 0 90 180 270 | 0 |
| `canvas.reducedMotion` | no animations | false |
| `canvas.pixel` | `{enabled, width, height, x, y, integerScale}` (LED wall at a fixed pixel size; `integerScale` is unused for now) | – |
| `theme.background`, `theme.headerBackground` | Fill: colour, `{gradient}` or `{image, fit: cover\|contain, dim: 0–1}` | `#0f0f0f`, dark gradient |
| `theme.text`, `mutedText`, `accent`, `rowBackground`, `rowAltBackground`, `rowSeparator` | CSS colours | white, grey, `#00d9ff`, … |
| `theme.laneColors` | colours per lane (from the first lane, repeating) | – |
| `theme.highlight.{first,second,third,finished,running,dq}` | CSS colours | gold, silver, bronze, green, yellow, red |
| `theme.font.{family,timeFamily}` | `system` `inter` `roboto-condensed` `barlow-condensed` `oswald` `roboto-mono` `pixel` | `inter`, `roboto-mono` |
| `theme.font.{weight,nameWeight,uppercaseNames}` | 100–900, boolean | 500, 600, false |
| `theme.fontScale.{header,table,footer}` | multipliers | 1 |
| `header.visible`, `header.height` | boolean, % of the canvas | true, 12 |
| `header.left/center/right` | `eventNumber` `eventName` `heat` `heatOfCount` `runningTime` `clock` `meetingName` `meetingLogo` `stateIndicator` `finalBadge` `customText` | number + name / – / final badge, heat x/y, running time, state |
| `header.customText`, `header.finalBadgeText` | text | –, `FINALE` |
| `footer.visible`, `footer.height`, `footer.items` | items: `nextHeat` `ticker` `sponsors` `liveUrl` `qrCode` (shows the URL as text) `clock`; drawn only if an item has content | false, 6, `nextHeat` |
| `footer.tickerText`, `footer.sponsors` | text, image paths/URLs (rotate every 8 s) | – |
| `table.columns[]` | `{id, width (fr), align, visible, label?, showIn?: scene ids}`; ids: `lane` `rank` `name` `year` `team` `style` `registrationTime` `meter` `lap` `lastSplit` `finalTime` `time` `diffToRegistration` `diffToLeader` `points` `status` | lane, rank (results), name, own style (only shown when a lane has one), team, meter (live), registration time (next heat/start list), time (live/results), points (results) |
| `table.nameFormat` | `first last` `last, first` `LAST first` `f. last` `last` `first` | `first last` |
| `table.teamFormat` | `full` `short` (SV/SC/SSV/SG, no "e.V.") `hidden` | `short` |
| `table.emptyLanes` | `show` `dim` `hide` | `show` |
| `table.splitDisplay` | `latest` `latestWithMeter` `all` | `latest` |
| `table.showHeaderRow`, `finishFlash`, `reorderAnimation` | booleans | false, true, true |
| `table.textOverflow` | `shrink` `ellipsis` | `shrink` |
| `table.splitColumns` | `auto` 1 2 | `auto` |
| `table.liveDiff` | live scene: `diffToRegistration` counts running time − registration time while a lane swims (negative until the registration time, running precision), then the final difference | true |
| `time.format` | `auto` (ss,hh / m:ss,hh) `m:ss,hh` `ss,hh` | `auto` |
| `time.decimal`, `runningPrecision`, `diffSign` | `,` `.` / `tenths` `hundredths` / boolean | `,`, `tenths`, true |
| `results.sortKey` | `finalTime`, `diffToRegistration` (signed: biggest improvement first), `closestToRegistration` (absolute difference: closest to the registration time wins), `points`, `lane` | `finalTime` |
| `results.ranking` | `onFinish` `live` (rank lanes as they finish, by the sort key) | `onFinish` |
| `results.podium` | highlight places 1–3 | true |
| `automation.*` | `autoResults`, `resultsSeconds`, `autoNextHeat`, `nextHeatUntil` (`start` or seconds), `autoBreak`, `breakAfterMinutes`, `finalOverrides` | true, 15, true, `start`, false, 10, true |
| `finalOverrides` | `{theme?, header?, title?}` applied to finals | gold accent, `FINALE` |
| `scenes[]` | `{id, type, name?, enabled, title?, subtitle?, body?, image?, countdownTo? ("HH:mm" or ISO), showClock?, showLogo?, showNextEvent?, align?, textScale?, background?, textColor?}` | the 8 standard scenes |
| `shortcuts` | key → scene id | F1–F6 |

**Validation** (`validateDisplayConfig`, on every load and save): a wrong `format` or a newer `version` is an error;
everything else is cleaned (`PROFILE_SCHEMA` in `display-config.functions.ts`): unknown keys and invalid values are
dropped and reported as warnings, profiles without id/name or with a preset/duplicate id are dropped. `main.js` only
checks the envelope and writes atomically (temp file + rename).

**Versions:** there are two. The **profile set** (`.srdisplay` export, server data) has `DISPLAY_CONFIG_VERSION` (1):
raise it and add a migration `DISPLAY_MIGRATIONS[oldVersion]` (raw object in, raw object out); older sets are migrated
step by step on load, import and download. The **local file** has `DISPLAY_STORE_VERSION` (2, in
`display-store.functions.ts`); `parseDisplayStore()` converts older files (version 1 → `unassigned`, see above).

**Export/import:** `.srdisplay` = `{format, version, exportedAt, profiles}` (one or all profiles; exporting a preset
writes a profile `basedOn` it). On export, `main.js` embeds local image files (absolute paths or `file://`) as data
URLs, up to 2 MB each. On import, ids and names that already exist get new ones ("Name (2)"), unknown `basedOn`
presets are dropped with a warning.

## Presets

| Id | Name | For |
| --- | --- | --- |
| `preset-classic-dark` | Klassisch dunkel | the default: dark, cyan accent, lane, name, team, time; points in the results |
| `preset-projector-light` | Projektor hell | daylight halls, weak projectors: light background, strong colours |
| `preset-led-compact` | LED-Wand kompakt | LED walls: black, condensed bold font, lane + last name + time, 3 % safe area, no animations |
| `preset-broadcast` | Broadcast | blue panels, logo, clock, rank, gap to the leader and points, ticker footer, live ranking |
| `preset-final` | Finale | gold accent, FINALE badge, podium; also a template for final overrides |
| `preset-kids` | Kinderschwimmen | lane colours, first names, final times only, friendly break screen |
| `preset-target-time` | Meldezeit-Wettbewerb | target-time races: registration time, time and live difference; ranked by closeness to the registration time (`closestToRegistration`, live ranking) |
| `preset-led-pixel-384` | LED-Wand Pixel 384×192 | pixel mode, Silkscreen pixel font, lane + last name + time |

## IPC

Display channels in `main.js` (all channels: [architecture.md](architecture.md#ipc-channels-mainjs); pattern:
[ipc-communication.md](ipc-communication.md)).

| Channel | Kind | Purpose |
| --- | --- | --- |
| `display:update-model` | on | main window pushes the model (ignored if the `version` is unchanged) |
| `display:get-model` / `display:model-changed` | handle / main → renderer | read the model / "model changed" (not to the sender) |
| `display:get-config` / `display:set-config` / `display:config-changed` | handle / handle / main → renderer | read / write `display-config.json` / "config changed" |
| `display:export` / `display:import` | handle | save / open dialog for `.srdisplay` |
| `display:embed-images` | handle | local image paths in a profile set → data URLs (before the server upload) |
| `display:set-scene` / `display:get-scenes` / `display:scene-changed` | handle / handle / main → renderer | pin or release (`scene: null`) a scene per profile |
| `window:create-display` | handle | `{profileId, screenId, fullscreen, title, pixel}` → opens a display window |
| `display:list-screens` / `display:screens-changed` | handle / main → renderer | screens (id, label, bounds, scale, primary); changes when one is plugged in or removed |
| `display:list-windows` / `display:windows-changed` | handle / main → renderer | open display windows (profile, screen, fullscreen, pixel) |
| `display:close-window`, `display:set-window-profile` | handle | close a window / switch its profile (hash navigation) |
| `display:identify-screens` | handle | shows each screen's number on it for 3 s |

## Windows and screens

- **Windowed:** 1400×800, centred on the chosen screen. **Fullscreen:** on the chosen screen (macOS: simple
  fullscreen, no new space). **Pixel window** (profile with `canvas.pixel.enabled`): frameless, always on top, exactly
  the pixel size at `x/y` of the screen; it loads `?pixelWindow=1` and draws at 0,0.
- Suggested screen: a secondary screen without a display, else any secondary screen, else the main screen. The last
  profile and fullscreen setting per screen are kept in `config.windows` (per PC, for all meetings); "Zuletzt verwendete öffnen" reopens them.
- The Anzeige page and the display control (`sr-display-control`) open with the **last used profile** of the meeting
  on this PC (last selected in either dropdown or opened as a window; `localStorage.displayLastProfile`,
  `{<meet_id>: profileId}`, via `DisplayConfigService.lastProfileId()` / `rememberProfile()`). If it no longer
  exists, they fall back to the meeting's default profile.
- Display windows close with the main window (no model without it). The pointer hides after 2 s without movement.
- Switching a window to another profile navigates its hash; to or from a pixel profile the window is reopened.

## How to …

**Add a column**
1. Add the id to `COLUMN_IDS` (`model/display-profile.ts`); the schema and the editor's column list use it.
2. Text in `cellText()` (`display-render.functions.ts`); if it can be empty for a whole heat, add it to `COLLAPSIBLE`.
   Add its typical length to `COLUMN_CHARS`, and a minimum width to `COLUMN_MIN_EM` if it is a number.
3. If it needs data, add a field to `DisplayLane` and fill it in `buildDisplayLanes()` (`display-model.functions.ts`).
4. Label `DISPLAY.COLUMN.<id>` in `public/i18n/de.json` and `en.json`; a style for `.srd-col-<id>` in `display.scss` if
   needed. Tests in `display-render.functions.spec.ts`.

**Add a points base time table** (World Aquatics publishes new ones each year: LCM valid 1 Jan–31 Dec, SCM
1 Sep–31 Aug, at worldaquatics.com/swimming/points): add an entry to `BASE_TIME_TABLES` in
`core/points/points-base-times.ts` with `course`, `validFrom`/`validTo` and the seconds column of the PDF. Keep the old
tables, so meetings of past seasons keep their points.

**Add a header or footer item:** add it to `HEADER_ITEMS` / `FOOTER_ITEMS`, render it in the `@switch` of
`display-renderer.component.html`, add its length to `HEADER_ITEM_CHARS` (header) or a case in `footerHasContent()`
(footer), and the label `DISPLAY.SETTINGS.HEADER_ITEM.<id>` / `FOOTER_ITEM.<id>`.

**Add a scene type**
1. Add it to `SCENE_TYPES`; if users may create copies, also to `CUSTOM_SCENE_TYPES`.
2. Table scene: rows and header context in `sceneTable()` and the id in `TABLE_SCENES`. Panel scene: a `@case` in
   `display-panel.component.html`.
3. A standard instance in `STANDARD_SCENES` (every profile gets it), a label in `sceneLabel()` and the i18n keys
   `DISPLAY.SCENE.*` / `DISPLAY.SETTINGS.SCENE_TYPE.*`. If the automatic flow should use it: `autoScene()` + tests.

**Add a profile field:** type in `DisplayProfile`, default in `DEFAULT_PROFILE`, entry in `PROFILE_SCHEMA` (otherwise
validation drops it as unknown), the editor field in `display-settings.component.html` (`patch([...path], value)`),
and its use in the renderer. Existing stored profiles need no migration: missing fields come from the defaults.
Rename or remove a field only with a version bump and a migration.

**Add a preset:** an entry in `PRESETS` (partial; missing fields come from `DEFAULT_PROFILE`). The preset tests check
that every preset resolves to a valid, complete profile with the standard scenes.

## Testing

- `npm run test:ci`: pure functions (merge, sort, formatting, layout, scenes, config, windows), services (with a fake
  `ipcRenderer` for the Electron paths) and components.
- **Look at it:** `npm run serve` (or `npx ng serve --port 4298`) and open the demo route, or the **Anzeige** page
  (preview, "Rennen simulieren"). Real data: select a meeting in the main window (api-dev: `npx ng serve --build-target
  SwimResultsManager:build:test,development`).
- **Screenshot sweep:** drive headless Chrome over the DevTools protocol (`--headless=new --remote-debugging-port`,
  `Emulation.setDeviceMetricsOverride`, `Page.captureScreenshot`) through the demo route for each preset, size
  (1280×720, 1920×1080, 3840×2160, 1024×768, 2880×960, 1080×1080; pixel: 384×192, 512×256, 768×384), lane count
  and scene, and check in the page that no `.srd-row` ends below `.srd-canvas` and no `.srd-fit` has
  `scrollWidth > clientWidth` (cut text).
- In Electron (not covered by the tests): second screen, fullscreen, pixel window, switching profiles, two windows
  with different profiles, export/import round trip, config kept after a restart.

## Known limitations

- Lane-0 pools: the API sends `first_lane: 0` also when it is not set, so live data always starts at lane 1 (the
  model itself supports lane 0).
- The `qrCode` footer item shows the live URL as text (no QR library).
- The settings preview zooms pixel profiles with a CSS transform (smooth, not blocky); the real window is 1:1.
- Points: only the 2026 base times (SCM 2026/27, LCM 2026) are built in; other seasons use the nearest table.
  Meetings need `course` (meeting-service); set it on the meeting page in this app (`#/meeting`, "Bahnlänge").
- Pins and the editor's undo history are not persisted.
