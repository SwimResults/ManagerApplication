<div align="center">

<img src="electron/icons/icon.png" width="96" alt="SwimResults Manager icon">

# SwimResults Manager

**The pool-side desktop app for running a swimming meet live on [SwimResults](https://swimresults.de).**<br>
It takes times from the timing system and result files from the pool PC, pushes them to SwimResults, and drives
the scoreboard on projectors, TVs and LED walls.

[![Build](https://github.com/SwimResults/ManagerApplication/actions/workflows/build.yml/badge.svg)](https://github.com/SwimResults/ManagerApplication/actions/workflows/build.yml)
[![Latest release](https://img.shields.io/github/v/release/SwimResults/ManagerApplication?label=release)](https://github.com/SwimResults/ManagerApplication/releases/latest)
![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-informational)
[![License: GPL v3](https://img.shields.io/badge/license-GPLv3-blue)](LICENSE)

[**Download for Windows**](https://github.com/SwimResults/ManagerApplication/releases/latest/download/SwimResultsManager-Setup.exe) ·
[**Download for macOS**](https://github.com/SwimResults/ManagerApplication/releases/latest/download/SwimResultsManager-mac.dmg) ·
[All releases](https://github.com/SwimResults/ManagerApplication/releases)

<img src="docs/screenshots/display.png" alt="Display page: profile editor and live preview" width="100%">

</div>

## Features

| | |
| --- | --- |
| ⏱️ **Live timing** | **ALGE** over UDP and **OMEGA** over RS-485 serial (Swiss Timing OSM6 or UNT4): start, split and finish times go to SwimResults live. **Manual timing** without hardware: start the heat, then stop or type the times per lane; optionally also sent as OMEGA OSM6 on a serial port. |
| 📺 **Live display** | Any number of display windows for projectors, TVs and LED walls (also pixel-exact). Scenes for live, results, next heat, start list, break, logo and your own messages, with an automatic flow, manual override and shortcut keys. Profiles with your own columns, colours and fonts, 8 presets, a live preview with race simulation, World Aquatics points and target-time races. Export/import as `.srdisplay`. |
| 🏁 **Start list rules** | Qualification, semi-final and elimination heats (e.g. a points battle): the app proposes each heat's line-up by points or time, with lanes and styles, and shows ties at the cut for you to resolve. Nothing is applied until you confirm. Each start can have its own style (e.g. medley eliminations). |
| 📅 **Meet management** | Browse events and heats, change heat times and record incidents. Managers edit their meeting and create new ones step by step, also as the next edition of an earlier meeting; admins approve them before they go public. |
| 📤 **Import** | Upload result and start-list files or text (EasyWK, PDF to text), or let several file watchers re-upload result files whenever they change. |
| 🔄 **Synced per meeting** | Start list rules and display profiles are stored with the meeting on the server, so every PC at the pool uses the same settings. If two PCs change the same setting, you choose which version applies. |
| 🖥️ **Desktop app** | Windows and macOS (Intel and Apple Silicon), light and dark mode, simple/advanced/expert views, SwimResults login (OIDC), release notes after each update, and a serial port monitor for debugging hardware. |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/manual.png" alt="Manual timing"><br><sub><b>Manual timing</b>: heat, controls and optional OMEGA output</sub></td>
    <td width="50%"><img src="docs/screenshots/display-preview.png" alt="Live display"><br><sub><b>Live display</b>: a heat in progress, “Classic dark” preset</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/lineup-rule.png" alt="Start list rules"><br><sub><b>Start list rules</b>: a points battle over three heats</sub></td>
    <td><img src="docs/screenshots/schedule.png" alt="Schedule"><br><sub><b>Schedule</b>: planned vs. actual times per event</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/event.png" alt="Event view"><br><sub><b>Event</b>: heats with entry and final times</sub></td>
    <td><img src="docs/screenshots/newmeeting.png" alt="Create a meeting"><br><sub><b>New meeting</b>: guided creation for managers</sub></td>
  </tr>
</table>

## Download

| Build | Windows | macOS (universal) |
| --- | --- | --- |
| **Latest release** (for meets) | [Setup.exe](https://github.com/SwimResults/ManagerApplication/releases/latest/download/SwimResultsManager-Setup.exe) | [.dmg](https://github.com/SwimResults/ManagerApplication/releases/latest/download/SwimResultsManager-mac.dmg) |
| **Dev build** from `develop` (testing only) | [Setup.exe](https://github.com/SwimResults/ManagerApplication/releases/download/dev/SwimResultsManager-dev-Setup.exe) | [.dmg](https://github.com/SwimResults/ManagerApplication/releases/download/dev/SwimResultsManager-dev-mac.dmg) |

No GitHub account needed. Release notes are on the [releases page](https://github.com/SwimResults/ManagerApplication/releases) and in the app (click the version number at the bottom right).

## Development

Requires Node.js and npm. Hardware features (UDP, serial ports, display windows) only work inside Electron.

```bash
npm install
npm run electron-build-local   # dev build + start Electron (dev API config)
npm run serve                  # Angular only, in the browser (no hardware features)
npm run test:ci                # unit tests, headless Chrome (npm test = watch mode)
npm run make                   # installers for the current OS (make-win32, make-mac)
```

API URLs and the OAuth issuer are in [`src/environments/`](src/environments/): `development` (partly
`localhost`), `test` (`npm run electron-build-test`) and production (`npm run build`).

Feature branches go into `develop` (published as the **dev** prerelease); a release PR from `develop` into `master`
publishes `vX.Y.Z`. PRs with changes users notice add release notes to
[`public/release-notes.json`](public/release-notes.json); see [docs/releases.md](docs/releases.md).

<details>
<summary><b>Tech stack</b></summary>

| Layer | Tech |
| --- | --- |
| Shell | Electron 35 ([`main.js`](main.js)), Electron Forge 7 (Squirrel for Windows, universal DMG for macOS, deb, rpm) |
| UI | Angular 20 (standalone components, hash routing), Angular Material/CDK, SCSS design tokens, angular-split |
| API | [`@swimresults/angular`](https://github.com/SwimResults/swimresults-angular) for the SwimResults services (meeting, athlete, start, import, user) |
| i18n | ngx-translate, German and English ([`public/i18n/`](public/i18n/)) |
| Auth | angular-oauth2-oidc against Keycloak (`auth.swimresults.de`, PKCE) |
| Hardware | `node:dgram` (ALGE UDP), `serialport` 13 (OMEGA serial in and out) |
| Local server | Express 5 on `127.0.0.1:3000` serves the built app inside Electron |
| Tests / CI | Karma + Jasmine; GitHub Actions builds and tests Windows and macOS on every push and publishes releases ([build.yml](.github/workflows/build.yml)) |

</details>

## Documentation

| Doc | What's in it |
| --- | --- |
| [docs/architecture.md](docs/architecture.md) | Process model, code map, routes, IPC channels, data flows, settings sync |
| [docs/display.md](docs/display.md) | Live display: profiles, scenes, rendering, config format, presets |
| [docs/lineup-rules.md](docs/lineup-rules.md) | Start list rules: format, how proposals are made, ties |
| [docs/design.md](docs/design.md) | UI rules, design tokens, page skeleton |
| [docs/feature-development.md](docs/feature-development.md) | Adding pages, dialogs and API calls; permissions |
| [docs/releases.md](docs/releases.md) | Versions, CI releases, release notes |
| [docs/protocols/omega-osm6.md](docs/protocols/omega-osm6.md) | OMEGA OSM6 serial protocol |
| [docs/README.md](docs/README.md) | Full index · [AGENTS.md](AGENTS.md): quick start for AI coding agents |

## License

[GNU GPL v3](LICENSE) · Part of [SwimResults](https://github.com/SwimResults/SwimResults).
