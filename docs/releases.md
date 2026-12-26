# Releases and release notes

How versions, tags, releases and release notes work. The decisions behind it: [plans/releases.md](plans/releases.md).

## Downloads

Releases are public; no GitHub login needed.

| What | Link |
|---|---|
| Latest release, Windows | https://github.com/SwimResults/ManagerApplication/releases/latest/download/SwimResultsManager-Setup.exe |
| Latest release, macOS (Intel + Apple Silicon) | https://github.com/SwimResults/ManagerApplication/releases/latest/download/SwimResultsManager-mac.dmg |
| Dev build (`develop`, not for meetings), Windows | https://github.com/SwimResults/ManagerApplication/releases/download/dev/SwimResultsManager-dev-Setup.exe |
| Dev build, macOS | https://github.com/SwimResults/ManagerApplication/releases/download/dev/SwimResultsManager-dev-mac.dmg |
| All releases | https://github.com/SwimResults/ManagerApplication/releases |

Each release also has the installers under their versioned names, `SwimResultsManager-<version>-Setup.exe` and
`SwimResultsManager-<version>-mac.dmg`.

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

Every push, three jobs:
1. `check` (Linux): version (`scripts/ci-version.js`), release notes check, `npm run test:scripts`.
2. `build`, in parallel on Windows (`npm run test:ci`, `make-win32` → Squirrel `Setup.exe`) and macOS (`make-mac` →
   universal `.dmg`, see [macOS](#macos)); each uploads its installer as a workflow artifact (7 days, needs a login).
3. `publish` (Linux, `develop` and new `master` versions only): collects both installers and updates the release, so
   the two builds never write to the same release at once.

| Branch | Publishes |
|---|---|
| `master` | tag `vX.Y.Z` on the commit and release `vX.Y.Z` (latest) with the notes. Runs `release-notes.js check --release X.Y.Z` first and fails without notes for that version. If the tag already exists: nothing, warning "bump the version". |
| `develop` | prerelease `dev`: tag `dev` force-moved to the commit, old assets replaced, title "Dev build X.Y.Z-devN", notes = the `next` entry. Never "latest". |
| other | nothing |

CI never commits; it only creates `vX.Y.Z` and moves `dev`. A newer push cancels a running build of the same branch,
except on `master`.

## macOS

`npm run make-mac` (macOS only) builds one universal app for Intel and Apple Silicon and packs it into a `.dmg`
([`forge.config.js`](../forge.config.js)). What makes it work:
- `serialport` is not rebuilt on macOS (`rebuildConfig`): its N-API prebuild is already x64+arm64, and a per-arch rebuild
  produces different files that can't be merged. `osxUniversal.x64ArchFiles` allows that one identical file.
- The fuses plugin doesn't re-sign per arch (`resetAdHocDarwinSignature: false`); the merged app is signed once.
- `packagerConfig.ignore` keeps sources, caches and docs out of `app.asar` (on Windows too).

**Signing**, chosen automatically in CI:

| Secrets set | Result | What users see |
|---|---|---|
| none | ad-hoc signature (`postPackage` hook) | macOS blocks the first start: System Settings → Privacy & Security → "Open Anyway" (once). The release text says so. |
| `MACOS_CERTIFICATE`, `MACOS_CERTIFICATE_PASSWORD` | signed with the Developer ID, hardened runtime | still blocked on download (not notarized) |
| plus `APPLE_API_KEY_P8`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` (**set**, since 2026-12-03) | signed **and notarized** (ticket stapled) | opens normally |

Setting up signing (once, needs the Apple Developer account; only the Account Holder can create a Developer ID
certificate):
1. **Certificate:** in Xcode → Settings → Accounts → (team) → Manage Certificates → "+" → **Developer ID
   Application** (or developer.apple.com → Certificates). In Keychain Access export it *with its private key* as
   `.p12` with a password. Then `base64 -i DeveloperID.p12 | pbcopy` → repository secret `MACOS_CERTIFICATE`;
   the password → `MACOS_CERTIFICATE_PASSWORD`.
2. **Notarization key:** App Store Connect → Users and Access → Integrations → App Store Connect API → Team Keys →
   "+" (access: Developer). Download the `.p8` once; its full text → `APPLE_API_KEY_P8`, the Key ID →
   `APPLE_API_KEY_ID`, the Issuer ID (above the list) → `APPLE_API_ISSUER`.
3. Secrets go in GitHub → repository Settings → Secrets and variables → Actions. Never in a file in the repo.
4. The next build signs and notarizes; the job "Check macOS signature" runs `spctl --assess` and `stapler validate`.

The app needs macOS 13 or newer (since Electron 44).

Notes: a wrong certificate type ("Apple Development") fails the build with a clear error. GitHub's macOS (arm64) runners
are sometimes short on capacity; a job that waited 15 minutes is cancelled with "not acquired by Runner": just re-run it.

Locally: `APPLE_SIGN_IDENTITY="Developer ID Application: …" npm run make-mac` signs with a certificate from your
keychain; without it the app is signed ad hoc. The app has no own icon yet (Electron's default on both platforms).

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
