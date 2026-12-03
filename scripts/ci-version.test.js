// npm run test:scripts
const test = require('node:test');
const assert = require('node:assert');
const {decide, nextMinor} = require('./ci-version');

const tags = (...released) => (v) => released.includes(v);

test('master releases the package version once', () => {
  assert.deepStrictEqual(decide({branch: 'master', pkgVersion: '1.0.0', tagExists: tags(), commitsSinceTag: 400}),
    {kind: 'release', version: '1.0.0', base: '1.0.0', release: true});
  assert.strictEqual(decide({branch: 'master', pkgVersion: '1.0.0', tagExists: tags('1.0.0'), commitsSinceTag: 2}).release, false);
});

test('develop builds <base>-dev<N>, base moves to the next minor once released', () => {
  assert.strictEqual(decide({branch: 'develop', pkgVersion: '1.0.0', tagExists: tags(), commitsSinceTag: 12}).version, '1.0.0-dev12');
  const after = decide({branch: 'develop', pkgVersion: '1.0.0', tagExists: tags('1.0.0'), commitsSinceTag: 3});
  assert.deepStrictEqual(after, {kind: 'dev', version: '1.1.0-dev3', base: '1.1.0', release: true});
});

test('other branches only build', () => {
  assert.deepStrictEqual(decide({branch: 'feature/x', pkgVersion: '1.0.0', tagExists: tags(), commitsSinceTag: 1}),
    {kind: 'build', version: '1.0.0', base: '1.0.0', release: false});
});

test('rejects a package version that is not X.Y.Z', () => {
  assert.throws(() => decide({branch: 'master', pkgVersion: '1.0.0-dev1', tagExists: tags(), commitsSinceTag: 0}));
});

test('next minor resets the patch', () => {
  assert.strictEqual(nextMinor('1.2.3'), '1.3.0');
});
