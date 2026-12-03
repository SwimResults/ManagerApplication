import {
  compareVersions, formatReleaseDate, groupItems, historyEntries, notesToShow, parseAppVersion, parseReleaseNotes,
  ReleaseEntry, ReleaseNoteItem, releaseNoteLang, seenKey, textIn
} from './release-notes.functions';

const entry = (version: string, items: ReleaseNoteItem[] = [{type: 'new', de: `Neu ${version}`, en: `New ${version}`}]): ReleaseEntry =>
  ({version, date: version === 'next' ? null : '2026-12-01', items});

const RELEASES = [entry('next'), entry('1.2.0'), entry('1.1.0'), entry('1.0.1'), entry('1.0.0')];
const versions = (list: ReleaseEntry[]) => list.map(r => r.version);

describe('release-notes.functions', () => {
  it('parses release and dev versions, rejects anything else', () => {
    expect(parseAppVersion('1.1.0')).toEqual({base: '1.1.0', dev: false});
    expect(parseAppVersion('1.1.0-dev12')).toEqual({base: '1.1.0', dev: true});
    expect(parseAppVersion('unknown')).toBeNull();
    expect(parseAppVersion('1.1.0-beta.1')).toBeNull();
    expect(parseAppVersion(undefined)).toBeNull();
  });

  it('compares versions numerically', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('next', '1.0.0')).toBeNaN();
  });

  it('seen key: version, or dev: plus the upcoming version', () => {
    expect(seenKey('1.1.0')).toBe('1.1.0');
    expect(seenKey('1.2.0-dev3')).toBe('dev:1.2.0');
    expect(seenKey('unknown')).toBeNull();
  });

  describe('notesToShow', () => {
    it('fresh install shows only the running version', () => {
      expect(versions(notesToShow('1.1.0', null, RELEASES))).toEqual(['1.1.0']);
    });

    it('shows nothing once seen', () => {
      expect(notesToShow('1.1.0', '1.1.0', RELEASES)).toEqual([]);
      expect(notesToShow('1.3.0-dev4', 'dev:1.3.0', RELEASES)).toEqual([]);
    });

    it('shows every skipped version, newest first', () => {
      expect(versions(notesToShow('1.2.0', '1.0.0', RELEASES))).toEqual(['1.2.0', '1.1.0', '1.0.1']);
    });

    it('shows nothing after a downgrade or without an entry for the version', () => {
      expect(notesToShow('1.0.0', '1.2.0', RELEASES)).toEqual([]);
      expect(notesToShow('1.5.0', '1.5.0', RELEASES)).toEqual([]);
      expect(notesToShow('2.0.0', null, RELEASES)).toEqual([]);
    });

    it('dev builds show the next entry once per upcoming version', () => {
      expect(versions(notesToShow('1.3.0-dev4', '1.2.0', RELEASES))).toEqual(['next']);
      expect(versions(notesToShow('1.3.0-dev9', 'dev:1.2.0', RELEASES))).toEqual(['next']);
      expect(notesToShow('1.3.0-dev4', null, [entry('1.2.0')])).toEqual([]);
    });

    it('the release after its dev builds shows its final notes again', () => {
      expect(versions(notesToShow('1.2.0', 'dev:1.2.0', RELEASES))).toEqual(['1.2.0']);
    });

    it('unknown app version shows nothing', () => {
      expect(notesToShow('unknown', null, RELEASES)).toEqual([]);
    });
  });

  it('history: released up to the running version; next only in dev builds or unknown versions', () => {
    expect(versions(historyEntries('1.1.0', RELEASES))).toEqual(['1.1.0', '1.0.1', '1.0.0']);
    expect(versions(historyEntries('1.3.0-dev1', RELEASES))).toEqual(['next', '1.2.0', '1.1.0', '1.0.1', '1.0.0']);
    expect(versions(historyEntries(null, RELEASES))).toEqual(['next', '1.2.0', '1.1.0', '1.0.1', '1.0.0']);
  });

  it('language: English only for an English UI; text falls back to the other language', () => {
    expect(releaseNoteLang('en')).toBe('en');
    expect(releaseNoteLang('en-GB')).toBe('en');
    expect(releaseNoteLang(undefined)).toBe('de');
    expect(textIn({de: '', en: 'Only English'}, 'de')).toBe('Only English');
    expect(textIn({de: 'Deutsch', en: 'English'}, 'en')).toBe('English');
  });

  it('groups items in display order and leaves empty groups out', () => {
    const groups = groupItems(entry('1.0.0', [
      {type: 'fixed', de: 'B', en: 'Fixed'},
      {type: 'important', de: 'W', en: 'Important'},
      {type: 'fixed', de: 'B2', en: 'Fixed 2'},
    ]), 'en');
    expect(groups).toEqual([{type: 'important', texts: ['Important']}, {type: 'fixed', texts: ['Fixed', 'Fixed 2']}]);
  });

  it('formats dates per language, empty for none', () => {
    expect(formatReleaseDate('2026-12-03', 'de')).toContain('2026');
    expect(formatReleaseDate('2026-12-03', 'de')).toContain('3.');
    expect(formatReleaseDate(null, 'en')).toBe('');
    expect(formatReleaseDate('soon', 'en')).toBe('');
  });

  it('parses only well-formed entries', () => {
    expect(parseReleaseNotes(null)).toEqual([]);
    expect(parseReleaseNotes({releases: 'x'})).toEqual([]);
    const parsed = parseReleaseNotes({releases: [entry('1.0.0'), {version: '0.9.0', items: [{type: 'misc'}]}, null]});
    expect(versions(parsed)).toEqual(['1.0.0']);
  });
});
