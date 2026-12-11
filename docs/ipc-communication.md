# Multi-Window IPC Sync (live timing)

How the main window and the display window(s) share state. For the full channel list, see [architecture.md](architecture.md#ipc-channels-mainjs); the display channels are described in [display.md](display.md#ipc).

## Pattern: one writer, main relays

The **main window** does the timing (ALGE UDP, OMEGA serial, manual timing) and is the only window that writes the
timing state. Main stores it and passes each change on, with its value, to the other windows. Display windows only
follow; they never send `alge:update-*`, and their `OmegaService` ignores serial frames (which reach every window).

```
Main process (main.js)
├── sharedState { currentHeat, state, algeState, udpActive, viewMode, omegaSettings }
├── ipcMain.on('alge:update-*')     ← main window pushes changes
├── ipcMain.handle('alge:get-*')    ← read on startup
└── broadcastStateChange(type, value, sender) → 'alge:state-changed:<type>' with the value, to all windows except the sender

Main window (AlgeService.connectIpc(ipc, primary = true))
├── on startup: alge:get-* (adopted only if no timing data arrived meanwhile), then
└── local RxJS subjects → send alge:update-* on change

Display window (AlgeService.connectIpc(ipc, primary = false))
├── on alge:state-changed:* → push the value into the local subject
└── on startup: alge:get-* (dropped if a change arrived first)
```

Why: an earlier version had every window write, notified the sender too and re-read with `alge:get-*` on every
notification. Each window then replaced its heat with a copy that was one IPC round trip old. With the OMEGA running
clock (a change every 200 ms) and close finishes, lane times that arrived in between were lost from the live table
and the display, although they had already been sent to SwimResults. Covered by `alge.service.ipc-sync.spec.ts`.

## Flow: main window receives timing data

1. A UDP packet (ALGE) or serial frame (OMEGA) is parsed and updates `TimingStateService`.
2. `AlgeService` sees the change and sends `alge:update-current-heat` (serialised: `Map`s become arrays).
3. Main updates `sharedState.currentHeat` and sends `alge:state-changed:heat` with the heat to the display windows.
4. Display windows deserialise it and emit it locally.

Components only subscribe to `algeService.currentHeat` / `state`. They never touch IPC directly.

## Display channels

The live display uses the same pattern, but with **one writer** per piece of state and no echo back:

| State | Writer | Stored in main | Notification → read |
| --- | --- | --- | --- |
| Display model | main window (`DisplayModelService.publish`) | `sharedState.displayModel` | `display:model-changed` → `display:get-model` |
| Display config | any window (`DisplayConfigService.save`) | `display-config.json` | `display:config-changed` → `display:get-config` |
| Scene pins | any window (`DisplaySceneService`) | `sharedState.displayScenes` | `display:scene-changed` → `display:get-scenes` |
| Open display windows / screens | `main.js` itself | `displayWindows`, `screen` | `display:windows-changed` / `display:screens-changed` → `display:list-*` |

Main notifies all windows **except the sender** (the sender already has the value), so there is no update loop. The
model and config are plain JSON (no `Map`s), so no (de)serialisation is needed. Display windows never write the model;
they also run their own `AlgeService`/`OmegaService` (serial frames reach every window, but a display window's
`OmegaService` ignores them), which is why `DisplayDataService` must only run in the main window.

`view-mode` uses the same idea: `view-mode:set` persists the mode to `settings.json` and broadcasts `view-mode:changed`.

## Gotchas

- **Serialisation:** `CurrentHeatModel.competitors` and `splits` are `Map`s. They must be converted before IPC (structured clone drops the prototype logic the code relies on). Use the existing `serializeHeat` / `deserializeHeat`.
- **One writer:** never let a display window send `alge:update-*`, and never notify the sender. Either brings back
  older copies of the heat overwriting newer ones (lost lane times). The `alge:update-*` handlers also only broadcast
  on a real change (`!==` / `JSON.stringify`).
- **NgZone:** IPC callbacks run outside Angular's zone. Wrap subject updates in `ngZone.run(...)` or the UI won't refresh.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Display shows stale data | listeners registered in `setupIpcSync()` / `DisplayModelService`; DevTools console of the display window; the main window must be open (it builds the model) |
| Main state not updating | main window sends `alge:update-*`; add logging in `broadcastStateChange()` |
| New window starts empty | initial `alge:get-*` fetch on service construction |

## Possible future work

- WebSocket bridge so the display can run on another machine (the model is already plain JSON)
- Delta/batched updates for very high-frequency feeds
