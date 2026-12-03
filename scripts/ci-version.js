#!/usr/bin/env node
// CI: which version a build gets and whether it is published. Rules: docs/plans/releases.md ("Versioning").
//
//   master   → package.json version; release = true unless tag v<version> already exists
//   develop  → <base>-dev<N>: base = package.json version, or the next minor if v<version> is already released;
//              N = commits since the last v* tag (all commits if there is none). Not committed, set in the job only.
//   other    → package.json version, build only
//
// Prints key=value lines (kind, version, base, release) and appends them to $GITHUB_OUTPUT when set.
//   node scripts/ci-version.js [branch]     (default: $GITHUB_REF_NAME, else the current branch)

const {execSync} = require('child_process');
const fs = require('fs');
const path = require('path');

const git = (args) => execSync(`git ${args}`, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim();
const tryGit = (args) => {
  try {
    return git(args);
  } catch {
    return null;
  }
};

function nextMinor(version) {
  const [major, minor] = version.split('.').map(Number);
  return `${major}.${minor + 1}.0`;
}

/** Pure part, tested: the decision from branch, package version, existing tags and commit count. */
function decide({branch, pkgVersion, tagExists, commitsSinceTag}) {
  if (!/^\d+\.\d+\.\d+$/.test(pkgVersion)) throw new Error(`package.json version ${pkgVersion} is not X.Y.Z`);
  if (branch === 'master') {
    return {kind: 'release', version: pkgVersion, base: pkgVersion, release: !tagExists(pkgVersion)};
  }
  if (branch === 'develop') {
    const base = tagExists(pkgVersion) ? nextMinor(pkgVersion) : pkgVersion;
    // no dot before the number: Squirrel.Windows only accepts SemVer 1 prerelease labels
    return {kind: 'dev', version: `${base}-dev${commitsSinceTag}`, base, release: true};
  }
  return {kind: 'build', version: pkgVersion, base: pkgVersion, release: false};
}

function main() {
  const branch = process.argv[2] || process.env.GITHUB_REF_NAME || tryGit('rev-parse --abbrev-ref HEAD');
  const pkgVersion = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version;
  const lastTag = tryGit("describe --tags --abbrev=0 --match \"v[0-9]*\"");
  const commitsSinceTag = Number(git(`rev-list --count ${lastTag ? `${lastTag}..HEAD` : 'HEAD'}`));
  const result = decide({
    branch,
    pkgVersion,
    tagExists: (v) => tryGit(`rev-parse -q --verify refs/tags/v${v}`) !== null,
    commitsSinceTag,
  });
  const lines = Object.entries(result).map(([k, v]) => `${k}=${v}`);
  console.log(lines.join('\n'));
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, lines.join('\n') + '\n');
}

module.exports = {decide, nextMinor};

if (require.main === module) main();
