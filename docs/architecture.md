# Architecture

Last reviewed: 2026-11-25 (v0.3.3)

## Process model

```
┌──────────────────────── Electron main process (main.js) ────────────────────────┐
│ Express on 127.0.0.1:3000 serves dist/swim-results-manager/browser              │
│ sharedState: live-timing heat/state, viewMode, theme, omegaSettings              │
│ settings.json in app.getPath('userData')  ← viewMode, theme, omega in/out        │
│ SerialPort (optional native dep) → EOT framing → 'serial:message' to renderer    │
│ second SerialPort, write-only ← 'serial-out:write' (OSM6 output)                 │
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
| Main process (windows, IPC, Express, serial in and out, settings) | [`main.js`](../main.js) |
| Renderer → Node/IPC wrapper, UDP listener | [`electron.service.ts`](../src/app/core/service/electron.service.ts) |
| Routes | [`app.routes.ts`](../src/app/app.routes.ts) |
| Providers (hash router, i18n, OAuth, interceptors) | [`app.config.ts`](../src/app/app.config.ts) |
| Shell vs display layout switch | [`app.component.ts`](../src/app/app.component.ts) |
| Live display (model, profiles, scenes, renderer, windows, settings page) | [`src/app/display/`](../src/app/display/), code map in [display.md](display.md#code-map) |
| Start list rules (propose heat line-ups: qualification, elimination, own style per start) | [`src/app/lineup/`](../src/app/lineup/), see [lineup-rules.md](lineup-rules.md) |
| Shared timing state (heat, running state) | [`timing-state.service.ts`](../src/app/core/service/timing-state.service.ts) |
| ALGE parsing + cross-window IPC sync | [`alge.service.ts`](../src/app/core/service/alge.service.ts) |
| OMEGA parsing (OSM6 / UNT4) | [`omega.service.ts`](../src/app/core/service/omega.service.ts) |
| Serial port renderer API | [`serial-com.service.ts`](../src/app/core/service/serial-com.service.ts) |
| OMEGA output (send manual timing as OSM6) | [`omega-output.service.ts`](../src/app/core/service/omega-output.service.ts), encoder [`osm6-encoder.functions.ts`](../src/app/core/function/osm6-encoder.functions.ts) |
| Push timing to SwimResults (`START` / `time` / `STOP`) | [`import.service.ts`](../src/app/core/service/import.service.ts) |
| File (result list) auto-import / watcher | [`file-watcher.service.ts`](../src/app/core/service/file-watcher.service.ts) |
| Selected meeting (+ theme colours) | [`current-meeting.service.ts`](../src/app/core/service/current-meeting.service.ts) |
| Meetings in the header and on the meeting pages (`meeting/manage` for managers, else the public list) | [`meeting-list.service.ts`](../src/app/core/service/meeting-list.service.ts) |
| Meeting settings synced with meeting-service (start list rules, display profiles) | [`core/settings-sync/`](../src/app/core/settings-sync/), see [Meeting settings sync](#meeting-settings-sync) |
| Release notes: shown once per new version on start, history from the status bar version ([`public/release-notes.json`](../public/release-notes.json), format in [releases.md](releases.md)) | [`core/release-notes/`](../src/app/core/release-notes/), dialog [`release-notes-dialog`](../src/app/content/dialog/release-notes/) |
| Keycloak realm roles from the access token | `AuthService.roles`, [`token.functions.ts`](../src/app/core/function/token.functions.ts), `*srHasRole` |
| simple / advanced / expert UI modes | [`view-mode.service.ts`](../src/app/core/service/view-mode.service.ts), `active-view-mode.directive.ts` |
| Backend REST clients + API data models | [`@swimresults/angular`](https://github.com/SwimResults/swimresults-angular) (shared with the WebApplication; models based on the generated `@swimresults/api` types). Configured in [`app.config.ts`](../src/app/app.config.ts) (`SWIMRESULTS_API_CONFIG`: `environment.api_urls` + OAuth header for the import SSE stream) |
| App-only models (ALGE/OMEGA settings, state, import config) | [`src/app/core/model/`](../src/app/core/model/) |
| Global styles, design tokens (light/dark) | [`src/styles/`](../src/styles/), [`styles.scss`](../src/styles.scss); rules in [design.md](design.md) |
| API base URLs, OAuth issuer | [`src/environments/`](../src/environments/) |

## Source layout

```
src/app/
  content/        feature pages
    live-timing/  old-view (ALGE), omega, manual, com-test, view
    import/       manual import (file/text), auto-import (file watchers), logs/progress
    files/        file list of the selected meeting (uploads, links, announced files)
    event/        schedule (event list), event detail, own style per start editor (used on the start lists page)
    starts/       start list components
    dialog/       heat time / incident edit dialogs, release notes
    auth/         OAuth callback + logout
  display/        live display: model, pure functions, services, renderer, display window, control, settings page (docs/display.md)
  lineup/         start list rules: model, pure proposal functions, storage and data services, start lists page (docs/lineup-rules.md)
  core/           services, models, directives, guards, interceptors, pipes, functions; points/ (World Aquatics points);
                  settings-sync/ (meeting settings on the server); release-notes/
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
| `schedule`, `event/:event_number` | Event list / detail | meeting schedule, heats, incidents; detail links to the start lists page |
| `lineup`, `lineup/:event_number` | Start lists | event dropdown; start list rules (`?prepare=<heat>` opens that proposal) and own style per start ("Lagen je Start") |
| `meeting` | MeetingEditComponent (`content/meeting/`, route data `current`) | edit the meeting selected in the header (managers' entry point) |
| `files` | FileListComponent (`content/files/`) | the selected meeting's file list in the apps: add, edit, reorder, delete, upload or link files (managers of the meeting, admins); logic in `files.functions.ts` |
| `new-meeting` | MeetingCreateComponent | guided creation: how it works, new or continued meeting, the form (embedded MeetingEditComponent), what's next |
| `meetings` | MeetingListComponent (`adminGuard`) | admins: all meetings with their review state, approve/reject pending ones |
| `meetings/new`, `meetings/:id` | MeetingEditComponent | create a meeting (`?from=<id>` copies a previous iteration) / edit one (admins come here from the list) |
| `auth`, `auth/logout` | Auth / Logout | OAuth callbacks |
| `""` | MainComponent | home |

Express rewrites `/auth` → `/#/auth?...` and `/auth/logout` → `/#/auth/logout`, so the redirect URIs (`window.location.origin + '/auth'`) work with hash routing.

## Live-timing data flow

**ALGE (UDP):** UDP socket in the renderer (`ElectronService.startUdpListener`) → `AlgeService.processUdpMessage` → `TimingStateService` → `ImportService` POSTs to `{apiUrl}import/v1/alge/meet/{meet_id}`.

**OMEGA (serial):** main process opens `SerialPort` and frames bytes by EOT → `serial:message` → `SerialComService` → `OmegaService` parses OSM6 or UNT4 → `ImportService.startHeat/laneTime/stopHeat` (same endpoint). Protocol: [protocols/omega-osm6.md](protocols/omega-osm6.md).

**Manual:** [`live-timing-manual`](../src/app/content/live-timing/live-timing-manual/) page → [`ManualTimingService`](../src/app/core/service/manual-timing.service.ts) (stopwatch, plays the hardware's role) → `TimingStateService` + `ImportService.startHeat/laneTime/stopHeat` (same endpoint). Heats and athlete names come from the API (`EventService`, `StartService`, `HeatService.getCurrentAndNextHeat`); without a meeting, event/heat/distance are typed in. Times are ALGE units (1/10000 s), helpers in [`manual-timing.functions.ts`](../src/app/core/function/manual-timing.functions.ts). `ImportService.activity` reports every sent request with its result.

**OMEGA output (manual → OSM6):** optional, on the manual page. With the output port open, `ManualTimingService` also calls `OmegaOutputService` (Ready on heat selection, Start, split/finish times, Official end on finish). The encoder builds OSM6 frames as in the real capture, and main writes them to a second, write-only `SerialPort` (`serial-out:*`), independent of the OMEGA input port, plus a heartbeat every second. A second computer receives them on its OMEGA page (parser OSM6, lap interval = sender's pool length). Details: [protocols/omega-osm6.md](protocols/omega-osm6.md#6-sending-osm6-omega-output).

### Sending to SwimResults

`ImportService` turns starts, times and stops into requests and hands them to
[`TimingQueueService`](../src/app/core/service/timing-queue.service.ts):

- **Order:** one request after the other. The next one is sent when the server has answered.
- **Heat:** every time and STOP carries event and heat. ALGE: the heat that was started; OMEGA: the heat of the frame;
  manual: the selected heat. If none is known, they are left out and the server takes the heat that was started last.
- **No connection** (no answer within 15 s, status 0, 401, 408, 425, 429, 502, 503, 504): the request stays first in line and is
  tried again after 1, 2, 5 and then every 10 seconds, without limit. `age` tells the server how many milliseconds ago it
  happened, so a late START gets the right start time.
- **Refused** (422 and other 4xx, an `ERROR` answer, or 500 three times): it's put aside, so it doesn't hold up the others. The
  user can send it again or discard it.
- **On disk:** main keeps both lists in `timing-queue.json` (userData). After a restart they are sent as soon as live timing is
  started. The import password isn't saved.
- **Switched off:** while live timing is off, nothing is sent and nothing new is collected.
- **UI:** `sr-timing-queue` on the three live timing pages and an entry in the status bar, only if something is stuck or refused.

### Keeping the computer awake

Main blocks sleep ([`electron/sleep-blocker.js`](../electron/sleep-blocker.js)) while live timing, the ALGE UDP listener or the
OMEGA port is on. With an open display window the screens stay on too.

### Automatic import

[`FileWatcherService`](../src/app/core/service/file-watcher.service.ts) checks the file every 5 seconds and imports a change once
the file stays the same for one check. A version only counts as done when its import has finished. A failed import is tried again
after 20 seconds: without limit if SwimResults can't be reached or another import is running (409), otherwise up to five times
until the file changes. Only one automatic import runs at a time.

**Start/finish signals:** every source calls `TimingStateService.emitHeatStarted(source)` on the start signal (after resetting splits) and `emitHeatFinished(source)` on the finish signal, **before** it clears anything (ALGE clears names and splits on `Ready`, OMEGA clears splits). Subscribers of `heatStarted` / `heatFinished` get a `HeatEvent` (`{heat, at, source}`) with a deep copy of the heat. A finish is only emitted if a heat actually ran (state `RUNNING` or splits present). These are local to the window that parses the source; they are not synced over IPC.

Splits (`Competitor.splits`) are keyed by **metres** for all sources (OMEGA: lap × `lapIntervalMeters`).

**Live display:** the main window builds one `DisplayModel` (timing state + finish snapshot + API start lists, heat
counts, next heat and live status) in `DisplayDataService` and shares it over IPC; display windows (`#/display/<profile>`,
any number, any screen, also pixel-exact for LED walls) only render it with their profile (`display-config.json`) and
compute their scene (live → results → next heat, breaks) themselves; only manual scene pins are shared. Profiles are
edited on `#/display-setup`. Everything about it: [display.md](display.md).

**Timing state in other windows:** only the main window writes it: it sends `alge:update-*` to main, main stores the value and sends `alge:state-changed:*` with the value to the other windows (not back to the sender). Display windows only follow. Details: [ipc-communication.md](ipc-communication.md).

## Meeting settings sync

Settings that belong to a meeting (start list rules, kind `lineup-rules`; display profiles, kind `display`, see
[display.md, Configuration format](display.md#configuration-format)) are stored locally **and** on
meeting-service (`/meeting/meet/{meet_id}/settings/{kind}`, versioned documents, readable and writable by admins and
the meeting's managers), so the organisers can change them on another PC.

- **Local first:** the owning service (e.g. `LineupRulesService`) keeps the data in its local file as before, plus a
  `sync` map per meet_id: `{serverVersion, dirty, lastSyncedAt}`. A local save sets `dirty` and emits `localChanges`.
- **`MeetingSettingsSyncService`** (main window only, started in `AppComponent`) syncs every registered
  `SyncableKind` of the current meeting: on meeting change, login, page open (`syncNow()`), every 60 s and 0.5 s after
  a local save. One run: `list()` (versions only), then per kind `decide()`
  ([`settings-sync.functions.ts`](../src/app/core/settings-sync/settings-sync.functions.ts)):
  | local | server | action |
  | --- | --- | --- |
  | not dirty | same version / none | nothing |
  | dirty (or data never synced) | same version / none | upload (`PUT` with the server's version) |
  | not dirty | other version | download |
  | dirty | other version | conflict, unless the server data equals the local data |
- **Conflicts** are never resolved silently: the page shows `sr-settings-sync-conflict` with "Server-Version laden"
  (replace local data) and "Meine Version behalten" (`PUT` with the server's version). A `PUT` answered with 409
  goes the same way.
- **Status** per kind: `synced`, `syncing`, `local-only` (not logged in, or 401/403: no retries until login or meeting
  change), `offline` (status 0), `conflict`, `error`. `sr-settings-sync-status` shows it as a badge; the tooltip has
  the server change time, whether it was this account, the last sync and pending local changes.
- A kind may implement `prepareUpload` to change what is sent (the display kind embeds local images); its warnings
  show in the badge's tooltip.
- Display windows never call the API; they read the local files (`*:changed` IPC as before).

To add a kind: implement `SyncableKind` in the owning service, register it in `AppComponent`, and put the status
badge and conflict notice on its page.

## Start and settings file

- **One running SRM** (`requestSingleInstanceLock`): starting it again shows the window of the first one.
- **Port 3000** is fixed, because the login only accepts this address. If it's in use, a message offers to try again. The
  server starts once; opening the window again (macOS Dock) uses the same one.
- **`settings.json`** is written via a temp file, with a copy in `settings.json.bak`
  ([`electron/json-store.js`](../electron/json-store.js)). A broken file is replaced by the copy and kept as `settings.json.broken-<time>`.
- **Open dialogs** start in the folder used last, one per dialog (`lastFolders` in `settings.json`,
  [`electron/open-file.js`](../electron/open-file.js)). Electron itself always starts in "Downloads".
- The modules in `electron/` don't need Electron and are tested in `electron/main-process.test.js` (`npm run test:scripts`).

## IPC channels (`main.js`)

| Kind | Channels |
| --- | --- |
| `handle` (invoke) | `dialog:openFile`, `app:get-version`, `window:create-display`, `alge:get-current-heat`, `alge:get-state`, `alge:get-alge-state`, `alge:get-udp-active`, `display:get-model`, `display:set-scene`, `display:get-scenes`, `display:list-screens`, `display:list-windows`, `display:close-window`, `display:set-window-profile`, `display:identify-screens`, `display:get-config`, `display:set-config`, `display:export`, `display:import`, `display:embed-images`, `lineup-rules:get`, `lineup-rules:set`, `timing-queue:get`, `view-mode:get`, `view-mode:set`, `omega:get-settings`, `omega:set-settings`, `serial:list-ports`, `serial:get-status`, `serial:start-listening`, `serial:stop-listening`, `omega-output:get-settings`, `omega-output:set-settings`, `serial-out:get-status`, `serial-out:open`, `serial-out:close`, `serial-out:write` |
| `on` (renderer → main) | `alge:update-current-heat`, `alge:update-state`, `alge:update-alge-state`, `alge:update-udp-active`, `timing-queue:set`, `live-timing:active`, `display:update-model` (deduped by `version`) |
| main → renderer | `alge:state-changed:<type>` (with the value, to all windows except the sender), `display:model-changed`, `display:config-changed` and `display:scene-changed` and `lineup-rules:changed` (to all windows except the sender), `display:windows-changed`, `display:screens-changed`, `view-mode:changed`, `serial:message`, `serial:status`, `serial:error`, `omega-settings:changed`, `serial-out:status`, `omega-output:settings-changed` |

When you add a channel, update both sides and this table.

## Change checklists

- **Routing:** keep `withHashLocation()`, the Express `/auth` rewrites, and the `display`, `display/:profileId` and `display-setup` routes declared before `""`. Detect display windows with `isDisplayUrl()`, never `includes('/display')` (that matches `/display-setup`).
- **Live-timing state:** change `alge.service.ts`/`timing-state.service.ts` and the `sharedState` + handlers in `main.js` together.
- **Settings to persist:** add them to `sharedState`, the load/persist helpers and the `settings.json` writer in `main.js`, then add get/set IPC.
- **Native deps:** `serialport` loads optionally (the app still starts without it). Forge's `auto-unpack-natives` plugin handles packaging.

## Known technical debt

- Insecure `webPreferences` (`nodeIntegration`, no context isolation, `webSecurity: false`). Hardening means moving `window.require` usage behind a `contextBridge` preload.
- Timing pushes authenticate with a password in the request body (`ImportConfig`), not a JWT.
- `environment.ts` (dev) mixes localhost and api-dev URLs, so check it before debugging API errors.
- Many `*.spec.ts` files are untouched CLI scaffolds ("should create"). Shared test providers live in `src/test.ts`.
