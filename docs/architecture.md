# Architecture

Last reviewed: 2026-11-25 (v0.3.3)

## Process model

```
┌──────────────────────── Electron main process (main.js) ────────────────────────┐
│ Express on 127.0.0.1:3000 serves dist/swim-results-manager/browser              │
│ sharedState: live-timing heat/state, viewMode, theme, omegaSettings              │
│ settings.json in app.getPath('userData')  ← viewMode, theme, omega settings      │
│ SerialPort (optional native dep) → EOT framing → 'serial:message' to renderer    │
│ ipcMain handlers (table below)                                                   │
└───────────────▲───────────────────────────────────────────▲──────────────────────┘
                │ IPC                                       │ IPC
┌───────────────┴──────────── Main window ────┐   ┌────────┴── Display window ─────┐
│ Angular app (hash routing), full shell      │   │ same app at #/display          │
│ ALGE: UDP via node:dgram in the renderer    │   │ shell hidden, live board only  │
│ OMEGA: serial frames from main              │   │ reads shared heat state        │
└──────────────────────┬──────────────────────┘   └────────────────────────────────┘
                       │ HTTPS (JWT / OAuth2 PKCE via Keycloak)
              SwimResults backend APIs (api.swimresults.de/*)
```

- Renderer windows run with `nodeIntegration: true` and `contextIsolation: false`, so Angular reaches Node through `window.require(...)` inside [`electron.service.ts`](../src/app/core/service/electron.service.ts). `electron/preload.js` exists but is **not wired** into any window.
- Angular also runs in a plain browser (`npm run serve`). Every Electron-only code path is guarded with `electronService.isElectron`.

## Key files

| Concern | File |
| --- | --- |
| Main process (windows, IPC, Express, serial, settings) | [`main.js`](../main.js) |
| Renderer → Node/IPC wrapper, UDP listener | [`electron.service.ts`](../src/app/core/service/electron.service.ts) |
| Routes | [`app.routes.ts`](../src/app/app.routes.ts) |
| Providers (hash router, i18n, OAuth, interceptors) | [`app.config.ts`](../src/app/app.config.ts) |
| Shell vs display layout switch | [`app.component.ts`](../src/app/app.component.ts) |
| Display model (built in the main window, shared with display windows) | [`src/app/display/`](../src/app/display/): `model/display-model.ts`, pure `functions/` (merge, sort/rank, formatting), `service/display-data.service.ts` (builder), `service/display-model.service.ts` (IPC sync). Configuration: `model/display-profile.ts` (profile/config types), `model/display-presets.ts` (`DEFAULT_PROFILE` + 7 presets), `functions/display-config.functions.ts` (resolve, validate, migrate, export/import), `service/display-config.service.ts`. Rendering: `renderer/` (`sr-display-renderer`, table, panels, `fit-text.ts`), pure `functions/display-render.functions.ts` (canvas box, layout, rows/columns per scene, cell texts), `functions/display-demo.functions.ts`, styles + bundled fonts in `display/display.scss` (global, `srd-` classes) |
| Shared timing state (heat, running state) | [`timing-state.service.ts`](../src/app/core/service/timing-state.service.ts) |
| ALGE parsing + cross-window IPC sync | [`alge.service.ts`](../src/app/core/service/alge.service.ts) |
| OMEGA parsing (OSM6 / UNT4) | [`omega.service.ts`](../src/app/core/service/omega.service.ts) |
| Serial port renderer API | [`serial-com.service.ts`](../src/app/core/service/serial-com.service.ts) |
| Push timing to SwimResults (`START` / `time` / `STOP`) | [`import.service.ts`](../src/app/core/service/import.service.ts) |
| File (result list) auto-import / watcher | [`file-watcher.service.ts`](../src/app/core/service/file-watcher.service.ts) |
| Selected meeting (+ theme colours) | [`current-meeting.service.ts`](../src/app/core/service/current-meeting.service.ts) |
| simple / advanced / expert UI modes | [`view-mode.service.ts`](../src/app/core/service/view-mode.service.ts), `active-view-mode.directive.ts` |
| Backend REST clients + API data models | [`@swimresults/angular`](https://github.com/SwimResults/swimresults-angular) (shared with the WebApplication; models based on the generated `@swimresults/api` types). Configured in [`app.config.ts`](../src/app/app.config.ts) (`SWIMRESULTS_API_CONFIG`: `environment.api_urls` + OAuth header for the import SSE stream) |
| App-only models (ALGE/OMEGA settings, state, import config) | [`src/app/core/model/`](../src/app/core/model/) |
| Global styles, design tokens (light/dark) | [`src/styles/`](../src/styles/), [`styles.scss`](../src/styles.scss); rules in [design.md](design.md) |
| API base URLs, OAuth issuer | [`src/environments/`](../src/environments/) |

## Source layout

```
src/app/
  content/        feature pages
    live-timing/  old-view (ALGE), omega, manual, com-test, display, view
    import/       manual import (file/text), auto-import (file watchers), logs/progress
    event/        schedule (event list) and event detail
    starts/       start list components
    dialog/       heat time / incident edit dialogs
    auth/         OAuth callback + logout
  display/        live display: model types, pure functions, data + sync services (docs/plans/display.md)
  core/           services, models, directives, guards, interceptors, pipes, functions
  layout/         shell (header, sidebar, status bar, main), reusable UI elements, windows
public/i18n/      translations actually loaded at runtime (de, en)
```

`src/assets/i18n/` (cs, de, en, ru, ua) is **not** in the Angular `assets` config and looks unused.

## Routes (hash routing: `#/...`)

| Path | Component | Purpose |
| --- | --- | --- |
| `display`, `display/:profileId` | DisplayWindowComponent (`src/app/display/window/`) | display window (shell hidden): default or given profile; `?scene=` forces a scene; `?demo=<profileId>&lanes=8&scene=results&phase=finished&final=1` renders demo data (browser, screenshots) |
| `display-setup` | DisplaySettingsComponent (`src/app/display/settings/`, lazy) | display settings: profiles, editor tabs, live preview, display control |
| `old` | LiveTimingOldViewComponent | ALGE UDP live timing |
| `omega` | LiveTimingOmegaComponent | OMEGA serial live timing |
| `manual` | LiveTimingManualComponent | manual live timing: operator sends START / lane times / STOP by hand (advanced/expert) |
| `com-test` | LiveTimingComTestComponent | raw serial port tester |
| `import` / `auto-import` | Import / AutoImport views | upload or watch result files |
| `schedule`, `event/:event_number` | Event list / detail | meeting schedule, heats, incidents |
| `auth`, `auth/logout` | Auth / Logout | OAuth callbacks |
| `""` | MainComponent | home |

Express rewrites `/auth` → `/#/auth?...` and `/auth/logout` → `/#/auth/logout`, so the redirect URIs (`window.location.origin + '/auth'`) work with hash routing.

## Live-timing data flow

**ALGE (UDP):** UDP socket in the renderer (`ElectronService.startUdpListener`) → `AlgeService.processUdpMessage` → `TimingStateService` → `ImportService` POSTs to `{apiUrl}import/v1/alge/meet/{meet_id}`.

**OMEGA (serial):** main process opens `SerialPort` and frames bytes by EOT → `serial:message` → `SerialComService` → `OmegaService` parses OSM6 or UNT4 → `ImportService.startHeat/laneTime/stopHeat` (same endpoint). Protocol: [protocols/omega-osm6.md](protocols/omega-osm6.md).

**Manual:** [`live-timing-manual`](../src/app/content/live-timing/live-timing-manual/) page → [`ManualTimingService`](../src/app/core/service/manual-timing.service.ts) (stopwatch, plays the hardware's role) → `TimingStateService` + `ImportService.startHeat/laneTime/stopHeat` (same endpoint). Heats and athlete names come from the API (`EventService`, `StartService`, `HeatService.getCurrentAndNextHeat`); without a meeting, event/heat/distance are typed in. Times are ALGE units (1/10000 s), helpers in [`manual-timing.functions.ts`](../src/app/core/function/manual-timing.functions.ts). `ImportService.activity` reports every sent request with its result.

**Start/finish signals:** every source calls `TimingStateService.emitHeatStarted(source)` on the start signal (after resetting splits) and `emitHeatFinished(source)` on the finish signal, **before** it clears anything (ALGE clears names and splits on `Ready`, OMEGA clears splits). Subscribers of `heatStarted` / `heatFinished` get a `HeatEvent` (`{heat, at, source}`) with a deep copy of the heat. A finish is only emitted if a heat actually ran (state `RUNNING` or splits present). These are local to the window that parses the source; they are not synced over IPC.

Splits (`Competitor.splits`) are keyed by **metres** for all sources (OMEGA: lap × `lapIntervalMeters`).

**Display model:** [`DisplayDataService`](../src/app/display/service/display-data.service.ts) runs in the main window only (started by `AppComponent`; it skips itself when the URL hash is `#/display` in Electron, which is why `window:create-display` loads `/#/display` directly). It merges the timing state, the last finish snapshot and API data (event, start list, heat count, next heat; cached per meeting, responses after a meeting change are dropped) into a JSON `DisplayModel` with the pure `buildDisplayModel()`. Timing names win over API names field by field (`timingFirst`); timing names left over from the previous heat are ignored until they change. `DisplayModelService.publish()` sends it with `display:update-model`; main stores it and sends `display:model-changed` to the other windows, which re-read it with `display:get-model`. Without Electron the model stays in memory. No meeting or API errors → timing data only.

**Display configuration:** profiles (look, layout, columns, scenes, automation) live in `display-config.json` in `userData` (not `settings.json`). Stored profiles are partial: `resolveProfile()` fills them from their preset (`basedOn`) and `DEFAULT_PROFILE`, and applies the final overrides for finals. The 7 presets are built in and read-only (ids `preset-*`). `DisplayConfigService` validates and migrates everything it reads (`validateDisplayConfig`: unknown keys/invalid values are dropped with a warning, a wrong `format` or a newer `version` is an error); `main.js` only checks the envelope, writes atomically and sends `display:config-changed` to the other windows. Export/import: `.srdisplay` files (`{format: 'swimresults-display', version, exportedAt, profiles}`), written/read by `main.js` with save/open dialogs; on export local image paths are embedded as data URLs (max. 2 MB each). Browser fallback: `localStorage` (`displayConfig`), export as download, import via `importText()`.

**Display rendering:** `DisplayWindowComponent` resolves the profile (final overrides for finals in live/results) and passes profile, model and scene to `sr-display-renderer`, which is pure (no services) and sizes everything from its own box (ResizeObserver): canvas (aspect ratio/letterbox, safe area, rotation, pixel mode = exact px area), header/footer heights in % of the canvas, row height from the lane count (at least `minRows`), fonts from the row height capped by the width, column grid with `em` minimums for numbers. Texts that don't fit shrink to 50 % (`fit-text.ts`), then ellipsis. **Scenes:** every window computes the scene itself with the pure `currentScene()` (`functions/display-scene.functions.ts`) from the shared model (incl. `timeline` and the live status), its profile's `automation` and the clock: live while running → results for `resultsSeconds` after the finish → next heat (until the start, or for `nextHeatUntil` s; only while the timing system still shows the finished heat) → live; optional break from the live status (`BREAK`) or after `breakAfterMinutes` without activity. Only manual pins travel over IPC: `DisplaySceneService` (`display:set-scene` / `display:get-scenes` / `display:scene-changed`, per profile id, not persisted). Control: `sr-display-control` (on the ALGE, OMEGA, manual and display settings pages) and the profile's shortcut keys (F1–F6, Esc = automatic) in the display window and, while the panel is shown, in the main window (not in form fields or dialogs). Fonts are bundled via `@fontsource` (offline).

**Display settings** (`#/display-setup`, sidebar "Anzeige", all view modes): edits the selected profile as a complete `DisplayProfile` and saves `diffProfile()` (only what differs from its preset) ~150 ms after the last change, so open display windows follow live. Presets are read-only (fieldset disabled, "Duplizieren" to edit). Small undo history (20 steps, per selected profile), reset to preset, export/import, default profile. The global `nameSource` is set in the "Ergebnisse & Ablauf" tab. Preview: `sr-display-preview` renders the profile with demo data (frame ratio, lanes, scene or automatic, phase, final) or a time-lapse race (`simulateRace`, 4×) that runs through the automatic flow; pixel profiles at their pixel size with integer zoom.

**Display windows and screens:** `window:create-display` takes `{profileId, screenId, fullscreen, title, pixel}` and opens `#/display/<profileId>` on that screen: windowed (centred), fullscreen (macOS: simple fullscreen, no new space), or for pixel-mode profiles a frameless, always-on-top window of exactly the pixel size at `x`/`y` on the screen (`?pixelWindow=1`, the renderer then draws at 0,0). `main.js` tracks open display windows (`displayWindows`), lists them and the screens, switches a window's profile by hash navigation, closes them with the main window (which builds the model), and can flash each screen's number (`display:identify-screens`). `DisplayWindowService` (renderer) suggests a free secondary screen, remembers the last profile/fullscreen per screen in `config.windows` and can reopen them. The mouse pointer hides after 2 s in display windows. The Material Symbols icon font is bundled (`material-symbols` package), so the UI works offline.

**Display window:** the renderer sends `alge:update-*` to main. Main stores the value and broadcasts `alge:state-changed:*`, and every window re-reads with `alge:get-*`. Details: [ipc-communication.md](ipc-communication.md).

## IPC channels (`main.js`)

| Kind | Channels |
| --- | --- |
| `handle` (invoke) | `dialog:openFile`, `app:get-version`, `window:create-display`, `alge:get-current-heat`, `alge:get-state`, `alge:get-alge-state`, `alge:get-udp-active`, `display:get-model`, `display:set-scene`, `display:get-scenes`, `display:list-screens`, `display:list-windows`, `display:close-window`, `display:set-window-profile`, `display:identify-screens`, `display:get-config`, `display:set-config`, `display:export`, `display:import`, `view-mode:get`, `view-mode:set`, `omega:get-settings`, `omega:set-settings`, `serial:list-ports`, `serial:get-status`, `serial:start-listening`, `serial:stop-listening` |
| `on` (renderer → main) | `alge:update-current-heat`, `alge:update-state`, `alge:update-alge-state`, `alge:update-udp-active`, `display:update-model` (deduped by `version`) |
| main → renderer | `alge:state-changed:<type>`, `display:model-changed`, `display:config-changed` and `display:scene-changed` (to all windows except the sender), `display:windows-changed`, `display:screens-changed`, `view-mode:changed`, `serial:message`, `serial:status`, `serial:error` |

When you add a channel, update both sides and this table.

## Change checklists

- **Routing:** keep `withHashLocation()`, the Express `/auth` rewrites, and `display` declared before `""`.
- **Live-timing state:** change `alge.service.ts`/`timing-state.service.ts` and the `sharedState` + handlers in `main.js` together.
- **Settings to persist:** add them to `sharedState`, the load/persist helpers and the `settings.json` writer in `main.js`, then add get/set IPC.
- **Native deps:** `serialport` loads optionally (the app still starts without it). Forge's `auto-unpack-natives` plugin handles packaging.

## Known technical debt

- Insecure `webPreferences` (`nodeIntegration`, no context isolation, `webSecurity: false`). Hardening means moving `window.require` usage behind a `contextBridge` preload.
- Timing pushes authenticate with a password in the request body (`ImportConfig`), not a JWT.
- `environment.ts` (dev) mixes localhost and api-dev URLs, so check it before debugging API errors.
- Many `*.spec.ts` files are untouched CLI scaffolds ("should create"). Shared test providers live in `src/test.ts`.
