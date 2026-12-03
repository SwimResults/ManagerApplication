// Release notes (public/release-notes.json): which notes to show for which app version. Pure and tested.
// File format and rules: docs/plans/releases.md; the file is validated by scripts/release-notes.js check.

export type ReleaseNoteLang = 'de' | 'en';
export type ReleaseNoteType = 'important' | 'new' | 'improved' | 'fixed';

/** Display order of the item groups. */
export const RELEASE_NOTE_TYPES: ReleaseNoteType[] = ['important', 'new', 'improved', 'fixed'];

/** Version id of the notes for the not yet released version (dev builds). */
export const NEXT_VERSION = 'next';

export interface ReleaseNoteItem {
  type: ReleaseNoteType;
  de: string;
  en: string;
}

export interface ReleaseEntry {
  version: string;
  date: string | null;
  summary?: {de: string; en: string} | null;
  items: ReleaseNoteItem[];
}

export interface ReleaseNotesFile {
  releases: ReleaseEntry[];
}

export interface ReleaseNoteGroup {
  type: ReleaseNoteType;
  texts: string[];
}

interface ParsedVersion {
  base: string;
  dev: boolean;
}

const VERSION = /^(\d+)\.(\d+)\.(\d+)(-dev\d+)?$/;
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/** `1.1.0` → release, `1.1.0-dev12` → dev build of 1.1.0; anything else (`unknown`, `...`) → null. */
export function parseAppVersion(version: string | null | undefined): ParsedVersion | null {
  const m = VERSION.exec((version ?? '').trim());
  return m ? {base: `${m[1]}.${m[2]}.${m[3]}`, dev: !!m[4]} : null;
}

/** Compares X.Y.Z versions; NaN if one isn't X.Y.Z. */
export function compareVersions(a: string, b: string): number {
  const pa = SEMVER.exec(a);
  const pb = SEMVER.exec(b);
  if (!pa || !pb) return NaN;
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d !== 0) return d;
  }
  return 0;
}

/** What is stored as "seen" once the notes of `appVersion` were shown: `1.1.0`, or `dev:1.1.0` for its dev builds. */
export function seenKey(appVersion: string): string | null {
  const v = parseAppVersion(appVersion);
  if (!v) return null;
  return v.dev ? `dev:${v.base}` : v.base;
}

/**
 * Notes to show once on start, newest first.
 * - Dev builds: the `next` entry, once per upcoming version (not on every dev build).
 * - Releases: every entry after the last seen version up to the running one, so skipped versions are shown too. After a
 *   dev build of the same version (`dev:X`), X is shown again (its notes are final now). Without anything seen (fresh
 *   install): only the running version.
 */
export function notesToShow(appVersion: string, lastSeen: string | null, releases: ReleaseEntry[]): ReleaseEntry[] {
  const v = parseAppVersion(appVersion);
  const key = seenKey(appVersion);
  if (!v || !key || lastSeen === key) return [];

  if (v.dev) return releases.filter(r => r.version === NEXT_VERSION).slice(0, 1);

  const released = releases.filter(r => SEMVER.test(r.version) && compareVersions(r.version, v.base) <= 0);
  const seenDev = lastSeen?.startsWith('dev:') ? lastSeen.slice(4) : null;
  let shown: ReleaseEntry[];
  if (seenDev && SEMVER.test(seenDev)) {
    shown = released.filter(r => compareVersions(r.version, seenDev) >= 0);
  } else if (lastSeen && SEMVER.test(lastSeen)) {
    shown = released.filter(r => compareVersions(r.version, lastSeen) > 0);
  } else {
    shown = released.filter(r => r.version === v.base);
  }
  return [...shown].sort((a, b) => compareVersions(b.version, a.version));
}

/**
 * All notes for the history view, newest first: released versions up to the running one, plus `next` in dev builds.
 * Unknown version (browser, `ng serve`): everything.
 */
export function historyEntries(appVersion: string | null, releases: ReleaseEntry[]): ReleaseEntry[] {
  const v = parseAppVersion(appVersion);
  const next = releases.filter(r => r.version === NEXT_VERSION);
  const released = releases
    .filter(r => SEMVER.test(r.version) && (!v || compareVersions(r.version, v.base) <= 0))
    .sort((a, b) => compareVersions(b.version, a.version));
  return !v || v.dev ? [...next, ...released] : released;
}

/** `de` unless the UI language is English. */
export function releaseNoteLang(uiLang: string | null | undefined): ReleaseNoteLang {
  return uiLang?.toLowerCase().startsWith('en') ? 'en' : 'de';
}

/** Text in `lang`, falling back to the other language when it is empty. */
export function textIn(text: {de: string; en: string} | null | undefined, lang: ReleaseNoteLang): string {
  if (!text) return '';
  const other: ReleaseNoteLang = lang === 'de' ? 'en' : 'de';
  return text[lang]?.trim() ? text[lang] : (text[other] ?? '');
}

/** The entry's items in display order, grouped by type; empty groups left out. */
export function groupItems(entry: ReleaseEntry, lang: ReleaseNoteLang): ReleaseNoteGroup[] {
  return RELEASE_NOTE_TYPES
    .map(type => ({type, texts: entry.items.filter(i => i.type === type).map(i => textIn(i, lang)).filter(t => !!t)}))
    .filter(g => g.texts.length > 0);
}

/** `2026-12-03` → localised date (`3. Dez. 2026` / `Dec 3, 2026`); empty for no or invalid dates. */
export function formatReleaseDate(date: string | null | undefined, lang: ReleaseNoteLang): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Intl.DateTimeFormat(lang === 'de' ? 'de-DE' : 'en-GB', {dateStyle: 'medium'}).format(d);
}

/** Only well-formed entries of a loaded file (a broken file must not break the app). */
export function parseReleaseNotes(data: unknown): ReleaseEntry[] {
  const releases = (data as ReleaseNotesFile | null)?.releases;
  if (!Array.isArray(releases)) return [];
  return releases.filter((r): r is ReleaseEntry =>
    !!r && typeof r.version === 'string' && Array.isArray(r.items)
    && r.items.every(i => !!i && RELEASE_NOTE_TYPES.includes(i.type)));
}
