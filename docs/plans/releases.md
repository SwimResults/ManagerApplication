# Plan: versioned releases and bilingual release notes

Status: **done** (steps 1–4 2026-12-03; step 5: first release 1.0.0, 2026-12-09). Current behaviour and reference:
[../releases.md](../releases.md) · Created 2026-12-03 · Repo: ManagerApplication (no backend change)

Read first: [../../AGENTS.md](../../AGENTS.md), [../architecture.md](../architecture.md), [../design.md](../design.md),
[../feature-development.md](../feature-development.md) (dialogs).

## Goals

1. **Public downloads.** Builds are downloadable without a GitHub login. Workflow artifacts need a login even in a
   public repo, release assets don't, so builds are published as **release assets**.
2. **No release spam.** One release per real version from `master`, plus **one** rolling prerelease for `develop`
   that is updated in place.
3. **The app shows the real version.** `package.json` `version` is the version shown in the status bar
   (`app.getVersion()`). Dev builds show a recognisable dev version.
4. **Release notes in German and English**, written once, shown in the GitHub release **and** in the app.
5. **"What's new" once.** The first time a new version is opened, its release notes are shown once. They can be
   opened again at any time.
6. **Notes are always written by the agent.** Every PR with a user-visible change adds its release notes; the release
   PR finalises them.

## Starting point

- `.github/workflows/build.yml` builds Windows (`npm run make-win32`) on every branch push, uploads `out/make` as a
  workflow artifact (~310 MB, 90 days) and creates a release only on `v*` tags (`softprops/action-gh-release@v1`).
  No `v*` tag was ever pushed, so there are no releases.
- `package.json` `version` is `0.3.3` since the initial commit; the status bar shows `'v' + appVersion` from
  `ElectronService.getAppVersion()` (`main.js`: `app.getVersion()`).
- Old tags `BGF26`, `CSSF25`, `OMKGE26` (builds used at meetings, early 2026) stay untouched.
- `master` is not branch-protected. `develop` is ~150 commits ahead of `master`.

## Decisions to take before step 3

| Question | Default if not decided otherwise |
|---|---|
| First release version | **1.0.0** (design overhaul, display, start list rules, meetings since 0.3.3) |
| Platforms | Windows only, as today (macOS/Linux makers exist in `forge.config.js` but are not built) |
| Link the stable download URLs from DownloadPage/Homepage | Later, separate PR in that repo |

## Design

### Versioning

- **`package.json` `version` on `master` = the released version.** It is changed only in the release PR
  (`develop` → `master`), by the agent: **minor** if the notes contain `new` items, else **patch**; major only when
  asked.
- **CI never commits.** It only creates/moves tags. No bump commits, no drift between `master` and `develop`.
- **Dev builds** get their version set inside the CI job only (`npm version <v> --no-git-tag-version`, not
  committed): `<base>-dev<N>`, e.g. `1.1.0-dev12`.
  - `N` = commits since the last `v*` tag (`git describe --tags --match 'v*'`; checkout with `fetch-depth: 0`).
  - `base` = `package.json` version; if tag `v<version>` already exists, the next minor (`1.0.0` → `1.1.0`).
  - No dot in the prerelease part (`-dev12`, not `-dev.12`): Squirrel.Windows only accepts SemVer 1 prerelease
    labels.

### Tags and releases

| Push to | Version | Tag | Release |
|---|---|---|---|
| `master` | `package.json` | `vX.Y.Z`, created by CI on that commit | `vX.Y.Z`, latest, notes from `release-notes.json` |
| `master`, tag `vX.Y.Z` already exists | – | – | none (build only, warning in the job summary) |
| `develop` | `<base>-dev<N>` | `dev`, force-moved by CI | `dev`, prerelease, updated in place (old assets deleted) |
| other branches / PRs | `package.json` | – | none; workflow artifact kept 7 days |

- Release creation uses the `gh` CLI (`gh release create/upload/edit`, `--clobber`) with
  `permissions: contents: write`; `softprops/action-gh-release@v1` goes.
- The `tags: v*` trigger goes (tags are created by CI; pushes with `GITHUB_TOKEN` don't start workflows anyway).
- `concurrency: release-${{ github.ref }}` with `cancel-in-progress` on `develop`, so the `dev` release always matches
  the newest commit; never cancelled on `master`.
- `npm run test:ci` runs before the build; a red test never becomes a release.
- **Stable asset names** next to the versioned ones, so links never change:
  - latest: `https://github.com/SwimResults/ManagerApplication/releases/latest/download/SwimResultsManager-Setup.exe`
  - dev: `https://github.com/SwimResults/ManagerApplication/releases/download/dev/SwimResultsManager-dev-Setup.exe`

### Release notes source: `public/release-notes.json`

One file, all versions, newest first. In `public/` so it is bundled into the app like `public/i18n/*.json`; read by CI
for the GitHub release body. German and English sit **side by side per item**, so they cannot drift apart.

```json
{
  "releases": [
    {
      "version": "next",
      "date": null,
      "summary": {"de": "…", "en": "…"},
      "items": [
        {"type": "new", "de": "Eigene Lage je Start …", "en": "Own style per start …"},
        {"type": "fixed", "de": "…", "en": "…"}
      ]
    },
    {"version": "1.0.0", "date": "2026-12-05", "summary": {"de": "…", "en": "…"}, "items": [ … ]}
  ]
}
```

- `type`: `important` (action needed, e.g. a server update or changed behaviour), `new`, `improved`, `fixed`. Shown in
  that order, headings translated (`Wichtig / Neu / Verbessert / Behoben`, `Important / New / Improved / Fixed`).
- `summary` is optional (one or two sentences).
- **`"version": "next"`** collects the notes for the not yet released version on `develop`. The release PR renames it to
  the real version and sets `date`. At most one `next` entry; on `master` none.
- Plain text only (no Markdown/HTML) so the app renders it safely without a Markdown library.

### `scripts/release-notes.js` (Node, no dependencies)

- `check [--release <version>]`: valid JSON and shape, every item has non-empty `de` and `en`, known `type`, versions
  unique, newest first, at most one `next`. With `--release`: an entry for exactly that version exists, has a `date`,
  and there is no `next` entry.
- `render <version|next> [--dev <devVersion> <sha>]`: Markdown for the GitHub release body: English section, then
  German section (`## What's new in 1.1.0` … `## Neu in 1.1.0` …), stable download links at the end. With `--dev`, a
  header "Development build `1.1.0-dev12` (`abc1234`), not for production use" and the `next` notes.
- CI: `check` on every build; on `master` `check --release <version>` **fails the job before the release is created**;
  on `develop` a missing `next` entry is only a warning.

### In the app

- `src/app/core/release-notes/release-notes.functions.ts` (pure, unit-tested):
  - `baseVersion(appVersion)`: `1.1.0-dev12` → `1.1.0`.
  - `notesToShow(appVersion, lastSeen, releases)`: release builds: all entries newer than `lastSeen` up to the
    current version (someone skipping 1.1 sees 1.1 and 1.2); dev builds: the `next` entry. Empty if nothing matches.
  - `seenKey(appVersion)`: release `1.1.0`, dev `dev:1.1.0` – dev builds show the `next` notes once per upcoming
    version, not on every dev build.
- `ReleaseNotesService` (`core/release-notes/`): loads `release-notes.json` via `HttpClient` (same as i18n), language
  = `TranslateService.currentLang ?? 'de'`, fallback to the other language if a text is missing. "Last seen" in
  `localStorage` (`releaseNotesSeen`); works in Electron and in `ng serve`.
- **Show once:** on app start in the **main window only** (not display windows, `isDisplayUrl()`), if
  `notesToShow` is non-empty, open the dialog and store `seenKey` when it is closed. A fresh install also shows it
  once (an overview of the current version).
- `ReleaseNotesDialogComponent` in `src/app/content/dialog/release-notes/`, opened via `DialogService`: title
  "Neu in Version X" / "What's new in X", summary, items grouped by type; in history mode all versions, newest first,
  with date. Design tokens only, see `docs/design.md`.
- **Open again:** the version element in the status bar becomes clickable (opens the history); plus an entry
  "Versionshinweise" / "Release notes" where the app shows its about/settings info.
- New UI strings (`RELEASE_NOTES.*`) in `public/i18n/de.json` and `en.json`.

### Writing the notes (agent rule, goes into `AGENTS.md`)

- **Every PR with a user-visible change** adds items to the `next` entry of `public/release-notes.json` (creates it if
  missing), German and English. No item for pure refactoring, docs, CI or tests.
- Written for the people using the app at the pool (timekeepers, organisers), not for developers: what changes for
  them, no file/class names, no PR numbers. One sentence per item, German first-class (not a literal translation).
- **Release PR** (`develop` → `master`): rename `next` to the new version, set `date`, merge/shorten items, write the
  `summary`, bump `package.json` (+ `package-lock.json`) accordingly. `node scripts/release-notes.js check --release
  <version>` must pass.

## Implementation steps

Each step is one PR into `develop` (branch `feature/release-<n>-…`), builds and passes `npm run test:ci`.

### Step 1 — Release notes data and script ✅ (2026-12-03)

Done: `public/release-notes.json` with the `next` entry (changes since 0.3.3, July 2026: the incident dialog and PRs
#1–#18; 0.3.x builds were already in use at meetings, so earlier work is not listed). `scripts/release-notes.js`
(`check`, `render`), `npm run release-notes:check`, `npm run test:scripts` (Node test runner, 7 tests). The file is
copied to the build output like `public/i18n`.

Planned:
`public/release-notes.json` with the `next` entry: the agent writes the notes for everything since 0.3.3 (from the
merged PRs #1–#18 and the commits on `develop` since `master`; grouped, user-facing, de + en). `scripts/release-notes.js`
(`check`, `render`) and `npm run release-notes:check`. No CI change yet.

### Step 2 — In the app ✅ (2026-12-03)

Done: `core/release-notes/release-notes.functions.ts` (`parseAppVersion`, `seenKey`, `notesToShow`, `historyEntries`,
`groupItems`, `textIn`, `formatReleaseDate`, `parseReleaseNotes`), `ReleaseNotesService` (`showOnStart()` from
`AppComponent`, `openHistory()`), `ReleaseNotesDialogComponent` via `DialogService.openReleaseNotes()`, the status bar
version (icon `campaign`) opens the history, `RELEASE_NOTES.*` i18n. Deviations:
- Releases are shown newest first; a broken or missing file shows nothing and marks nothing as seen.
- The seen key is written when the dialog is closed (closing the app with the dialog open shows it again).
- No separate about/settings entry: the app has no such page; the status bar version is the only entry point.
- In the browser (`ng serve`) the version is unknown: nothing is shown on start, the version element is hidden.
- `important` items are shown as a warning notice at the top of a version.
- The feature's own release note item was added to `next` (the rule from step 4 applied already).

Planned:
Pure functions + specs, `ReleaseNotesService`, dialog, show-once on start, status bar click, i18n keys. Docs:
`docs/architecture.md` (code map), `docs/feature-development.md` (release notes rule, link to this plan).

### Step 3 — CI workflow ✅ (2026-12-03)

Done: `.github/workflows/build.yml` rewritten; version decision in `scripts/ci-version.js` (pure `decide()`, tested in
`test:scripts`), so it can be tried locally: `node scripts/ci-version.js develop`. Deviations:
- The base for dev versions is the next **minor** once `v<version>` is released (not the next patch): `develop` mostly
  collects features; the release PR still picks minor or patch from the notes.
- Until the first `v*` tag exists, dev builds count all commits and use the untagged `package.json` version
  (`0.3.3-dev2xx`); this ends with step 5.
- Only the Squirrel `Setup.exe` is published (no `.nupkg`/`RELEASES`: there are no automatic updates).
- The workflow artifact holds only the installer (166 MB instead of 310 MB) for 7 days on every branch.
- Checked: feature-branch run (version, notes check, 385 tests on Windows, installer collected, no release), and the
  first `develop` run: prerelease "Dev build 0.3.3-dev209", tag `dev` on the merge commit, both installers
  (166 MB), download without login (HTTP 200), notes rendered. The in-place update is checked with the next push to
  `develop` (merge of step 4).

Planned:
Rewrite `build.yml` as designed (test, version, build, `dev` release on `develop`, `vX.Y.Z` release on `master`,
stable asset names, 7-day artifacts for other branches). Verify on `develop`: `dev` release appears, app shows
`…-devN`, download works logged out, second push replaces the assets instead of adding a release.

### Step 4 — Rule and docs ✅ (2026-12-03)

Done: `docs/releases.md` (downloads, versions, CI, notes format and writing rules, app behaviour, how to release,
hotfix); `AGENTS.md` (read-on-demand link, release notes rule, branch rule corrected: feature PRs target `develop`,
`develop` → `master` only as a release PR); README download section and CI row; code/doc pointers moved from this plan
to `docs/releases.md`.

Planned:
`AGENTS.md` rule "Writing the notes" + release procedure; `docs/releases.md` (current behaviour: versions, tags, links,
how to release); plan status → implemented.

### Step 5 — First release

Release PR `develop` → `master`: `next` → `1.0.0` (or the decided version), date, summary, `package.json` bump. After
the merge: `v1.0.0` tag and release exist, notes in both languages, stable "latest" link works logged out, the app
shows the notes once. Then `develop` continues with a new `next` entry from the next user-visible PR.

### Addendum — macOS build (2026-12-03)

Asked for before the first release: a downloadable macOS build (no App Store). Done: universal `.dmg` (Intel + Apple
Silicon) built in parallel to Windows; the workflow is now `check` → `build` (Windows, macOS) → `publish`, so both
installers land in the same release. Signing is automatic: ad hoc without secrets (users confirm once in Privacy &
Security, the release text says how), Developer ID + notarization once the Apple secrets exist. Details and the setup
steps: [../releases.md](../releases.md#macos). Problems solved on the way: per-arch `serialport` rebuild (skipped,
universal prebuild), per-arch ad-hoc re-signing by the fuses plugin (off, signed once after the merge), and the whole
project folder in `app.asar` (2 GB locally; now an ignore list, 77 MB).

