# Releases and release notes

How versions, tags, releases and release notes work. The decisions behind it: [plans/releases.md](plans/releases.md).

## Downloads

Releases are public; no GitHub login needed.

| What | Link |
|---|---|
| Latest release (Windows installer) | https://github.com/SwimResults/ManagerApplication/releases/latest/download/SwimResultsManager-Setup.exe |
| Current dev build (`develop`, not for meetings) | https://github.com/SwimResults/ManagerApplication/releases/download/dev/SwimResultsManager-dev-Setup.exe |
| All releases | https://github.com/SwimResults/ManagerApplication/releases |

Each release also has the installer under its versioned name, `SwimResultsManager-<version>-Setup.exe`.

## Versions

- `package.json` `version` is the version the app shows (status bar, `app.getVersion()`).
- On `master` it is the released version. It changes **only in the release PR** (`develop` → `master`): minor if the
  notes have `new` items, else patch; major only when asked. Also update `package-lock.json` (`npm version <v>
  --no-git-tag-version`).
- Dev builds get `<base>-dev<N>`, set in the CI job only (never committed): base = `package.json` version, or the next
  minor once that version is released; N = commits since the last `v*` tag. Example: `1.1.0-dev12`. No dot before the
  number, because Squirrel.Windows only accepts SemVer 1 prerelease labels.
- Try it locally: `node scripts/ci-version.js develop` (or `master`, or a branch name).

## What CI does (`.github/workflows/build.yml`)

Every push: version (`scripts/ci-version.js`), release notes check, `npm run test:scripts`, `npm run test:ci`, build,
Windows installer, workflow artifact (installer only, 7 days, needs a login).

| Branch | Publishes |
|---|---|
| `master` | tag `vX.Y.Z` on the commit and release `vX.Y.Z` (latest) with the notes. Runs `release-notes.js check --release X.Y.Z` first and fails without notes for that version. If the tag already exists: nothing, warning "bump the version". |
| `develop` | prerelease `dev`: tag `dev` force-moved to the commit, old assets replaced, title "Dev build X.Y.Z-devN", notes = the `next` entry. Never "latest". |
| other | nothing |

CI never commits; it only creates `vX.Y.Z` and moves `dev`. A newer push cancels a running build of the same branch,
except on `master`.

## Release notes

Source: [`public/release-notes.json`](../public/release-notes.json), bundled into the app and rendered into the GitHub
release body (English, then German, then the download link) by `scripts/release-notes.js render`.

```json
{"releases": [
  {"version": "next", "date": null,
   "summary": {"de": "…", "en": "…"},
   "items": [{"type": "new", "de": "…", "en": "…"}]},
  {"version": "1.0.0", "date": "2026-12-05", "summary": {"de": "…", "en": "…"}, "items": […]}
]}
```

- Newest first. `next` collects the notes for the upcoming version and is always first; at most one; never on
  `master`.
- `type`: `important` (action needed or changed behaviour; shown as a warning), `new`, `improved`, `fixed`.
- `summary` is optional. Plain text only, no Markdown or HTML.
- Check: `npm run release-notes:check`; preview the GitHub text: `node scripts/release-notes.js render next`.

### Writing them

- **Every PR with a change users notice** adds items to `next` (create it if missing), German and English. No items for
  refactoring, docs, CI or tests.
- Written for the people at the pool (timekeepers, organisers), not developers: what changes for them, in the app's
  words ("Wettkampf", "Lauf", "Startlisten", "Anzeige"). No file or class names, no PR numbers. One or two sentences per
  item; the German text is written, not translated word by word.

### In the app

- On start (main window only) the notes of a new version are shown once: every version after the last one seen up to
  the running one; a fresh install shows only the running version. Dev builds show `next` once per upcoming version.
  Seen is stored when the dialog is closed (`localStorage.releaseNotesSeen`).
- The version in the status bar opens all notes at any time.
- Code: [`core/release-notes/`](../src/app/core/release-notes/), dialog
  [`release-notes-dialog`](../src/app/content/dialog/release-notes/).

## Making a release

1. On a branch from `develop` (e.g. `release/1.1.0`):
   - pick the version (see Versions) and run `npm version <v> --no-git-tag-version`;
   - in `public/release-notes.json` rename `next` to the version, set `date` (release day), merge or shorten items,
     write the `summary`;
   - `node scripts/release-notes.js check --release <v>` must pass.
2. PR into `develop`, merge; then PR `develop` → `master` and merge (merge commit, so `develop` stays an ancestor).
3. CI on `master` creates `v<version>` and the release. Check it on the releases page and the "latest" link.
4. The next PR with a user-visible change on `develop` starts a new `next` entry; dev builds then count from the new tag.

Hotfix directly on `master`: same rules (version bump + notes entry), then merge `master` back into `develop`.
