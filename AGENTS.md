# AGENTS.md

Electron + Angular 22 desktop app ("SwimResults Manager"). Pool-side timing hardware (ALGE UDP, OMEGA serial) and result files go in, and the app pushes them to the SwimResults backend APIs. Overview and tech stack: [README.md](README.md).

## Read on demand (don't preload)

- Architecture, code map, routes, **IPC channel table**, checklists: [docs/architecture.md](docs/architecture.md)
- UI design rules, tokens, page skeleton (read before any UI change): [docs/design.md](docs/design.md)
- New pages/dialogs/API calls: recipe, UI elements, permissions, library methods, planned features: [docs/feature-development.md](docs/feature-development.md)
- Multi-window sync (`alge:*`, `display:*` channels): [docs/ipc-communication.md](docs/ipc-communication.md)
- Live display (projector/LED wall: model, profiles, scenes, renderer, windows, settings page): [docs/display.md](docs/display.md)
- Start list rules (qualification/elimination heats, own style per start): [docs/lineup-rules.md](docs/lineup-rules.md)
- Versions, CI releases (dev/master), release notes format and how to release: [docs/releases.md](docs/releases.md)
- OMEGA OSM6 serial protocol + real capture: [docs/protocols/omega-osm6.md](docs/protocols/omega-osm6.md)

## Where things are

- `main.js`: the Electron main process (windows, Express :3000, IPC, serial). Tested parts of it (settings file, sleep, server start, open dialogs) are in `electron/`
- `src/app/core/service/`: logic. `alge.service` (ALGE), `omega.service` (OMEGA), `import.service` (push timing), `file-watcher.service` (auto import), `electron.service` (Node/IPC bridge)
- REST clients and API models: the shared library `@swimresults/angular` (github.com/SwimResults/swimresults-angular), configured in `app.config.ts`. Only app-specific models stay in `src/app/core/model/`
- `src/app/content/`: feature pages. `src/app/layout/`: shell + reusable UI elements
- `src/app/display/`: the live display (logic in pure, tested `functions/`)
- `src/app/lineup/`: start list rules (logic in pure, tested `functions/`); `src/app/core/points/`: World Aquatics points
- `src/environments/`: API URLs / OAuth issuer (dev points partly at localhost)
- `public/i18n/{de,en}.json`: translations in use (`src/assets/i18n` is unused)

## Commands

```bash
npm run electron-build-local   # dev build + run in Electron
npm run build                  # production Angular build (required before npm start / make)
npm test                       # Karma/Jasmine (watch)
npm run test:ci                # Karma, single run, headless Chrome
npm run test:scripts           # Node tests: scripts/ and electron/
```

## Rules

- The renderer uses Node via `window.require` (`nodeIntegration: true`, no context isolation). Guard Node/IPC code with `electronService.isElectron` so `ng serve` keeps working.
- Keep hash routing (`withHashLocation()`), and keep the `display*` routes before `""`. Detect display windows with `isDisplayUrl()`.
- A new IPC channel needs changes in `main.js` **and** the renderer service, plus the table in `docs/architecture.md`.
- Wrap IPC/serial/UDP callbacks that update UI state in `NgZone.run`.
- Never commit secrets. The import password is user-entered at runtime.
- Styles use the design tokens (`var(--…)` from `src/styles/_tokens.scss`), never hard-coded colours, so light and dark mode keep working. Exception: the display itself (`src/app/display/display.scss`) takes its colours from the display profile.
- UI strings go through ngx-translate. Add keys to both `public/i18n/de.json` and `en.json`.
- Branches: feature PRs target `develop`; `develop` → `master` only as a release PR (see [docs/releases.md](docs/releases.md)).
- **Release notes:** every PR with a change users notice adds items to the `next` entry of `public/release-notes.json`, in German and English, written for the people at the pool (no file names, no PR numbers). `npm run release-notes:check` must pass. Don't change `package.json` `version` outside a release PR. Details: [docs/releases.md](docs/releases.md).
- Keep docs in `docs/`, not the repo root. Update the relevant doc when behaviour it describes changes.
