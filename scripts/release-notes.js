#!/usr/bin/env node
// Release notes (public/release-notes.json): validate and render the GitHub release body.
// Format and rules: docs/releases.md. No dependencies, so CI can run it before `npm install`.
//
//   node scripts/release-notes.js check [--release <version>]
//   node scripts/release-notes.js render <version|next> [--dev <devVersion> <sha>] [--mac-unsigned]

const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'public', 'release-notes.json');
const REPO = 'https://github.com/SwimResults/ManagerApplication';
const TYPES = ['important', 'new', 'improved', 'fixed'];
const LANGS = ['en', 'de'];
const HEADINGS = {
  en: {important: 'Important', new: 'New', improved: 'Improved', fixed: 'Fixed'},
  de: {important: 'Wichtig', new: 'Neu', improved: 'Verbessert', fixed: 'Behoben'},
};
const TITLE = {en: "What's new in", de: 'Neu in'};
const NEXT_TITLE = {en: 'Upcoming version', de: 'Kommende Version'};
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function compareVersions(a, b) {
  const pa = SEMVER.exec(a).slice(1).map(Number);
  const pb = SEMVER.exec(b).slice(1).map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

const isText = (v) => typeof v === 'string' && v.trim() !== '';

/** All problems of the notes file content; `release` additionally requires a finished entry for that version. */
function problems(data, release) {
  const out = [];
  if (!data || !Array.isArray(data.releases)) return ['top level must be {"releases": [...]}'];
  const seen = new Set();
  let previous = null;
  data.releases.forEach((r, i) => {
    const at = `releases[${i}] (${r && r.version})`;
    if (!r || typeof r !== 'object') return out.push(`releases[${i}]: not an object`);
    if (r.version === 'next') {
      if (i !== 0) out.push(`${at}: "next" must be the first entry`);
      if (r.date !== null && r.date !== undefined) out.push(`${at}: "next" has no date`);
    } else if (!SEMVER.test(r.version || '')) {
      out.push(`${at}: version must be "next" or X.Y.Z`);
    } else {
      if (!DATE.test(r.date || '')) out.push(`${at}: date must be YYYY-MM-DD`);
      if (previous && compareVersions(previous, r.version) <= 0) out.push(`${at}: versions must be newest first`);
      previous = r.version;
    }
    if (seen.has(r.version)) out.push(`${at}: duplicate version`);
    seen.add(r.version);
    if (r.summary !== undefined && r.summary !== null) {
      for (const l of LANGS) if (!isText(r.summary[l])) out.push(`${at}: summary.${l} missing`);
    }
    if (!Array.isArray(r.items) || r.items.length === 0) return out.push(`${at}: items must be a non-empty list`);
    r.items.forEach((item, j) => {
      if (!TYPES.includes(item.type)) out.push(`${at} items[${j}]: type must be one of ${TYPES.join(', ')}`);
      for (const l of LANGS) if (!isText(item[l])) out.push(`${at} items[${j}]: "${l}" missing`);
    });
  });
  if (release) {
    if (!SEMVER.test(release)) out.push(`--release ${release}: not X.Y.Z`);
    else if (!seen.has(release)) out.push(`no entry for version ${release} (rename "next" in the release PR)`);
    if (seen.has('next')) out.push('"next" must not exist on a release (rename it to the version)');
  }
  return out;
}

function renderLang(entry, lang, label) {
  const lines = [`## ${label}`, ''];
  if (entry.summary) lines.push(entry.summary[lang], '');
  for (const type of TYPES) {
    const items = entry.items.filter((i) => i.type === type);
    if (!items.length) continue;
    lines.push(`### ${HEADINGS[lang][type]}`, '', ...items.map((i) => `- ${i[lang]}`), '');
  }
  return lines;
}

/** Markdown body of the GitHub release for `version` ("next" for dev builds). */
function render(data, version, dev, options = {}) {
  const entry = data.releases.find((r) => r.version === version);
  const lines = [];
  if (dev) {
    lines.push(`> Development build \`${dev.version}\` (\`${dev.sha.slice(0, 7)}\`), not for use at a meeting.`,
      `> Entwicklungsversion \`${dev.version}\` (\`${dev.sha.slice(0, 7)}\`), nicht für den Einsatz bei Wettkämpfen.`, '');
  }
  if (!entry) {
    lines.push('No release notes yet. / Noch keine Versionshinweise.', '');
  } else {
    const label = (l) => version === 'next' ? NEXT_TITLE[l] : `${TITLE[l]} ${version}`;
    for (const l of LANGS) lines.push(...renderLang(entry, l, label(l)));
  }
  const base = dev ? `${REPO}/releases/download/dev/SwimResultsManager-dev` : `${REPO}/releases/latest/download/SwimResultsManager`;
  lines.push('---', '',
    `- Windows: ${base}-Setup.exe`,
    `- macOS (Intel + Apple Silicon): ${base}-mac.dmg`);
  if (options.macUnsigned) {
    lines.push('', '> macOS: not notarized yet. On first start: System Settings → Privacy & Security → "Open Anyway".',
      '> macOS: noch nicht notarisiert. Beim ersten Start: Systemeinstellungen → Datenschutz & Sicherheit → „Dennoch öffnen“.');
  }
  return lines.join('\n') + '\n';
}

function load() {
  return JSON.parse(fs.readFileSync(FILE, 'utf8'));
}

function main(argv) {
  const [cmd, ...args] = argv;
  if (cmd === 'check') {
    const i = args.indexOf('--release');
    const release = i >= 0 ? args[i + 1] : undefined;
    let data;
    try {
      data = load();
    } catch (e) {
      console.error(`release-notes.json: ${e.message}`);
      return 1;
    }
    const found = problems(data, release);
    found.forEach((p) => console.error(`release-notes.json: ${p}`));
    if (!found.length) console.log(`release-notes.json OK${release ? ` (release ${release})` : ''}`);
    return found.length ? 1 : 0;
  }
  if (cmd === 'render' && args[0]) {
    const i = args.indexOf('--dev');
    const dev = i >= 0 ? {version: args[i + 1], sha: args[i + 2] || ''} : undefined;
    process.stdout.write(render(load(), args[0], dev, {macUnsigned: args.includes('--mac-unsigned')}));
    return 0;
  }
  console.error('usage: release-notes.js check [--release <version>] | render <version|next> [--dev <devVersion> <sha>] [--mac-unsigned]');
  return 2;
}

module.exports = {problems, render, compareVersions};

if (require.main === module) process.exitCode = main(process.argv.slice(2));
