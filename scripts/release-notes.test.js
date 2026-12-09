// npm run test:scripts
const test = require('node:test');
const assert = require('node:assert');
const {problems, render} = require('./release-notes');

const item = (type = 'new') => ({type, de: 'Text', en: 'Text'});
const entry = (version, extra = {}) =>
  ({version, date: version === 'next' ? null : '2026-12-01', items: [item()], ...extra});

test('valid file has no problems', () => {
  assert.deepStrictEqual(problems({releases: [entry('next'), entry('1.1.0'), entry('1.0.0')]}), []);
});

test('missing language, unknown type and empty items are reported', () => {
  const found = problems({releases: [
    {version: '1.0.0', date: '2026-12-01', items: [{type: 'new', de: 'Text', en: ' '}, {type: 'misc', de: 'a', en: 'b'}]},
    {version: '0.9.0', date: '2026-11-01', items: []},
  ]});
  assert.strictEqual(found.length, 3);
});

test('order, duplicates, dates and the position of next are checked', () => {
  assert.ok(problems({releases: [entry('1.0.0'), entry('1.1.0')]}).some((p) => p.includes('newest first')));
  assert.ok(problems({releases: [entry('1.0.0'), entry('1.0.0')]}).some((p) => p.includes('duplicate')));
  assert.ok(problems({releases: [entry('1.0.0', {date: null})]}).some((p) => p.includes('date')));
  assert.ok(problems({releases: [entry('1.0.0'), entry('next')]}).some((p) => p.includes('first')));
});

test('--release needs the version and no next entry', () => {
  assert.deepStrictEqual(problems({releases: [entry('1.0.0')]}, '1.0.0'), []);
  assert.strictEqual(problems({releases: [entry('next'), entry('0.9.0')]}, '1.0.0').length, 2);
});

test('render: both languages, sections in fixed order, stable download link', () => {
  const md = render({releases: [entry('1.0.0', {
    summary: {de: 'Zusammenfassung', en: 'Summary'},
    items: [{type: 'fixed', de: 'Behoben A', en: 'Fixed A'}, {type: 'important', de: 'Wichtig B', en: 'Important B'}],
  })]}, '1.0.0');
  assert.ok(md.indexOf("## What's new in 1.0.0") < md.indexOf('## Neu in 1.0.0'));
  assert.ok(md.indexOf('### Important') < md.indexOf('### Fixed'));
  assert.ok(md.includes('- Behoben A') && md.includes('Summary'));
  assert.ok(md.includes('/releases/latest/download/SwimResultsManager-Setup.exe'));
  assert.ok(md.includes('/releases/latest/download/SwimResultsManager-mac.dmg'));
  assert.ok(!md.includes('Open Anyway'));
});

test('render: hint for unsigned macOS builds', () => {
  const md = render({releases: [entry('1.0.0')]}, '1.0.0', undefined, {macUnsigned: true});
  assert.ok(md.includes('Open Anyway') && md.includes('Dennoch öffnen'));
});

test('render dev: header with version and short sha, dev download link', () => {
  const md = render({releases: [entry('next')]}, 'next', {version: '1.0.0-dev5', sha: 'abcdef123456'});
  assert.ok(md.includes('`1.0.0-dev5` (`abcdef1`)'));
  assert.ok(md.includes('## Upcoming version') && md.includes('## Kommende Version'));
  assert.ok(md.includes('/releases/download/dev/SwimResultsManager-dev-Setup.exe'));
  assert.ok(md.includes('/releases/download/dev/SwimResultsManager-dev-mac.dmg'));
});

test('render without an entry says so', () => {
  assert.ok(render({releases: []}, 'next').includes('No release notes yet'));
});
