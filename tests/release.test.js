// Guards scripts/release.mjs, which CI runs after every merge to main.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseFragment, bumpVersion, applyRelease } from '../scripts/release.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
// Run against the real files so a format change there breaks this test, not CI.
const real = () => ({
  manifest: read('manifest.json'),
  pkg: read('package.json'),
  changelog: read('CHANGELOG.md'),
  data: read('dashboard/changelog-data.js'),
});
const loadData = (src) => { const root = {}; vm.runInNewContext(src, { globalThis: root }); return JSON.parse(JSON.stringify(root.TABOSAURUS_CHANGELOG)); }; // vm objects have foreign prototypes
const frag = (bump, user = '') => `bump: ${bump}\n\n## Developer\n\n- Dev note (${bump}).\n${user && `\n## User\n\n${user}\n`}`;

test('bumpVersion', () => {
  assert.equal(bumpVersion('0.4.5', 'patch'), '0.4.6');
  assert.equal(bumpVersion('0.4.5', 'minor'), '0.5.0');
  assert.equal(bumpVersion('0.4.5', 'major'), '1.0.0');
});

test('parseFragment rejects a missing bump or Developer section', () => {
  assert.throws(() => parseFragment('a.md', '## Developer\n- x'), /bump/);
  assert.throws(() => parseFragment('a.md', 'bump: huge\n## Developer\n- x'), /bump/);
  assert.throws(() => parseFragment('a.md', 'bump: patch\n## User\n- x'), /Developer/);
});

test('parseFragment joins wrapped user bullets into one item each', () => {
  const p = parseFragment('a.md', frag('patch', "- First item\n  wraps here.\n- It's second."));
  assert.deepEqual(p.user, ['First item wraps here.', "It's second."]);
});

test('applyRelease: highest bump wins, both versions and both changelogs updated', () => {
  const input = real();
  const old = JSON.parse(input.manifest).version;
  const { version, files } = applyRelease(input, [
    { name: 'a.md', text: frag('patch', "- Patch thing, with a 'quote'.") },
    { name: 'b.md', text: frag('minor', '- Minor thing.') },
  ], 'Jan 2027');

  assert.equal(version, bumpVersion(old, 'minor'));
  assert.equal(JSON.parse(files.manifest).version, version);
  assert.equal(JSON.parse(files.pkg).version, version);
  assert.ok(files.changelog.startsWith(`# Changelog\n\n## ${version}\n\n- Dev note (patch).\n- Dev note (minor).\n\n## ${old}\n`));

  const entries = loadData(files.data);
  assert.deepEqual(entries[0], {
    version, date: 'Jan 2027', tag: 'Latest', items: ["Patch thing, with a 'quote'.", 'Minor thing.'],
  });
  assert.equal(entries.filter((e) => e.tag === 'Latest').length, 1);
  assert.equal(entries.length, loadData(input.data).length + 1);
});

test('applyRelease: no user-facing items leaves the in-app changelog alone', () => {
  const input = real();
  const { files } = applyRelease(input, [{ name: 'a.md', text: frag('patch') }], 'Jan 2027');
  assert.equal(files.data, input.data);
});
