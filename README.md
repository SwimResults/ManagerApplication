# SwimResults Manager (Helper Application)

Desktop app for **swimming meet organisers and result services** to run their meeting in [SwimResults](https://swimresults.de). It takes data from timing hardware and result software on the pool PC and pushes it live to the SwimResults backend.

![screenshot](https://github.com/user-attachments/assets/13c5fbe9-b6d9-4037-9507-238536c92bc8)

## Download

No GitHub login needed:

- **Latest release:** [Windows](https://github.com/SwimResults/ManagerApplication/releases/latest/download/SwimResultsManager-Setup.exe) · [macOS](https://github.com/SwimResults/ManagerApplication/releases/latest/download/SwimResultsManager-mac.dmg) (Intel + Apple Silicon) · [all releases and notes](https://github.com/SwimResults/ManagerApplication/releases)
- **Dev build** (`develop`, not for meetings): [Windows](https://github.com/SwimResults/ManagerApplication/releases/download/dev/SwimResultsManager-dev-Setup.exe) · [macOS](https://github.com/SwimResults/ManagerApplication/releases/download/dev/SwimResultsManager-dev-mac.dmg)

## What it does

**Implemented**

- **Live timing, ALGE**: receives UDP packets and pushes heat start, split and finish times to SwimResults
- **Live timing, OMEGA**: reads the RS-485 serial port (Swiss Timing OSM6 or UNT4 protocol); COM settings persist across restarts
- **Manual live timing**: operator starts and finishes heats and sends split/finish times by hand (stopwatch or typed), with heats and athlete names loaded from SwimResults
- **Live display**: any number of display windows (projector, TV, LED wall, also pixel-exact for fixed-resolution LED walls) showing the running heat, sorted results, the next heat and break screens; names and events from SwimResults, an automatic flow with manual override and shortcut keys, and configurable profiles (8 presets, editor with live preview and race simulation, export/import)
- **Import**: upload result or start-list files and text (e.g. EasyWK, PDF to text)
- **Auto import**: several file watchers re-upload result files whenever they change
- **Schedule and events**: browse events and heats, edit heat times, record incidents
- **Meetings** (managers): edit the selected meeting, create meetings step by step (new or the next edition of a previous one); admins see all meetings and approve new ones before they go public
- **View modes**: simple, advanced and expert UI levels
- **Theme**: follows the system light/dark setting, or set to Light/Dark under View → Theme
- **SwimResults login**: OAuth2 / OIDC (Keycloak, PKCE)
- **Serial COM tester**: raw serial port monitor for hardware debugging

**Planned**: edit the meeting layout, DSV/LENEX import, participant/event/heat management, file list and schedule editing, certificate upload, billing, chat with the SwimResults team, data-consistency warnings.

## Tech stack

| Layer | Tech |
| --- | --- |
| Shell | Electron 35 (`main.js`), packaged with Electron Forge 7 (Squirrel/Windows, universal DMG/macOS, deb, rpm) |
| UI | Angular 20 (standalone components, hash routing), Angular Material/CDK, SCSS, angular-split |
| State | RxJS services |
| i18n | ngx-translate (`public/i18n/{de,en}.json`) |
| Auth | angular-oauth2-oidc against `auth.swimresults.de` (Keycloak) |
| Hardware I/O | `node:dgram` (ALGE UDP), `serialport` 13 (OMEGA serial) |
| Local server | Express 5 on `127.0.0.1:3000` serves the built Angular app inside Electron |
| Tests | Karma + Jasmine |
| CI | GitHub Actions ([build.yml](.github/workflows/build.yml)): Windows and macOS builds and tests on every push; `develop` updates the `dev` prerelease, `master` publishes `vX.Y.Z` with release notes ([docs/releases.md](docs/releases.md)) |

Backend: the SwimResults microservices (meeting, athlete, start, import, user), configured in [`src/environments/`](src/environments/).

## Getting started

```bash
npm install
npm run electron-build-local   # Angular dev build + start Electron
npm start                      # Electron Forge start (uses the existing dist/)
npm run serve                  # Angular in the browser only (no Electron/hardware features)
npm test                       # unit tests (watch)
npm run test:ci                # unit tests, single run, headless Chrome
npm run make                   # installers for the current OS (make-win32: Windows, make-mac: universal macOS .dmg)
```

Environment variants: `electron-build-test` (test config) and the default `build` (production).

## Documentation

- [docs/README.md](docs/README.md): documentation index
- [docs/architecture.md](docs/architecture.md): process model, code map, IPC channels, data flows
- [docs/display.md](docs/display.md): live display (projector/LED wall)
- [docs/ipc-communication.md](docs/ipc-communication.md): multi-window state sync
- [docs/protocols/omega-osm6.md](docs/protocols/omega-osm6.md): OMEGA OSM6 serial protocol
- [AGENTS.md](AGENTS.md): quick start for AI coding agents

## License

See [LICENSE](LICENSE).
