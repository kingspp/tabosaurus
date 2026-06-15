// export-import.test.js — JSON backup (exportData) and restore (importData).
//
// Import supports two modes (the UI lets the user pick):
//   - replace: the backup becomes the entire state.
//   - merge:   fold the backup into the current state (new projects added,
//              imported tabs added as fresh entries, URL frequency accumulated).
// Imported entries always have their live-tab links dropped — the Chrome tab
// ids came from another session.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

// Wrap a state object in the export envelope the app produces.
const envelope = (s) => ({ format: 'tabosaurus-export', version: '0.2.0', exportedAt: 'now', state: s });

test('exportData returns a versioned envelope wrapping the full state', async () => {
  const fix = state({ projects: [{ id: 'p1', name: 'Work' }], tabs: [entry({ id: 't1', projectId: 'p1' })] });
  const mock = await boot({ fixture: fix });
  const r = await send(mock, { type: 'exportData' });
  assert.equal(r.ok, true);
  assert.equal(r.payload.format, 'tabosaurus-export');
  assert.ok(r.payload.version, 'includes a version');
  assert.ok(r.payload.exportedAt, 'includes a timestamp');
  assert.ok(r.payload.state.projects.p1, 'state is embedded');
  assert.ok(r.payload.state.tabs.t1);
});

test('importData (replace) swaps in the backup and drops current data', async () => {
  const current = state({ projects: [{ id: 'p1', name: 'Old' }], tabs: [entry({ id: 't1', projectId: 'p1' })] });
  const mock = await boot({ fixture: current });

  const backup = state({ projects: [{ id: 'p2', name: 'New' }], tabs: [entry({ id: 'tb', projectId: 'p2', url: 'https://b' })] });
  const r = await send(mock, { type: 'importData', mode: 'replace', payload: envelope(backup) });
  assert.equal(r.ok, true);
  assert.equal(r.mode, 'replace');

  const s = await getState(mock);
  assert.ok(s.projects.p2, 'backup project present');
  assert.ok(!s.projects.p1, 'old project gone');
  assert.ok(s.projects.inbox, 'inbox still guaranteed');
  assert.ok(s.tabs.tb && !s.tabs.t1, 'tabs replaced');
});

test('importData (replace) detaches live-tab links from the backup', async () => {
  const mock = await boot();
  const backup = state({ tabs: [entry({ id: 'tb', url: 'https://b', liveTabId: 999, liveWindowId: 7 })] });
  await send(mock, { type: 'importData', mode: 'replace', payload: envelope(backup) });
  const s = await getState(mock);
  assert.equal(s.tabs.tb.liveTabId, null);
  assert.equal(s.tabs.tb.liveWindowId, null);
});

test('importData (merge) keeps current data, adds new projects and tabs, accumulates frequency', async () => {
  const current = state({
    projects: [{ id: 'p1', name: 'Mine' }],
    tabs: [entry({ id: 't1', projectId: 'p1', url: 'https://a' })],
    urlStats: { 'https://a': { count: 2, lastOpenedAt: 5 } },
  });
  const mock = await boot({ fixture: current });

  const backup = state({
    projects: [{ id: 'p2', name: 'Theirs' }],
    tabs: [entry({ id: 't2', projectId: 'p2', url: 'https://b' })],
    urlStats: { 'https://a': { count: 3, lastOpenedAt: 9 }, 'https://b': { count: 1, lastOpenedAt: 1 } },
  });
  const r = await send(mock, { type: 'importData', mode: 'merge', payload: envelope(backup) });
  assert.equal(r.mode, 'merge');

  const s = await getState(mock);
  assert.ok(s.projects.p1 && s.projects.p2, 'both projects present');
  assert.equal(Object.keys(s.tabs).length, 2, 'original + imported tab');
  // Imported tab got a fresh id but kept its url/project.
  const imported = Object.values(s.tabs).find(t => t.url === 'https://b');
  assert.ok(imported && imported.projectId === 'p2');
  assert.notEqual(imported.id, 't2', 'id regenerated to avoid collision');
  // Frequency accumulated.
  assert.equal(s.urlStats['https://a'].count, 5);
  assert.equal(s.urlStats['https://a'].lastOpenedAt, 9);
  assert.equal(s.urlStats['https://b'].count, 1);
});

test('importData accepts a bare state object (no envelope)', async () => {
  const mock = await boot();
  const bare = state({ projects: [{ id: 'p9', name: 'Bare' }] });
  const r = await send(mock, { type: 'importData', mode: 'replace', payload: bare });
  assert.equal(r.ok, true);
  const s = await getState(mock);
  assert.ok(s.projects.p9);
});

test('importData rejects a payload that is not Tabosaurus data', async () => {
  const mock = await boot();
  const r = await send(mock, { type: 'importData', mode: 'replace', payload: { hello: 'world' } });
  assert.equal(r.ok, false);
  assert.match(r.error, /valid Tabosaurus backup/i);
});

test('export then re-import (replace) round-trips the data', async () => {
  const fix = state({
    projects: [{ id: 'p1', name: 'Work' }],
    tabs: [entry({ id: 't1', projectId: 'p1', url: 'https://a' }), entry({ id: 't2', url: 'https://b' })],
  });
  const mock = await boot({ fixture: fix });
  const exp = await send(mock, { type: 'exportData' });

  // Fresh install, then import the export.
  const mock2 = await boot();
  await send(mock2, { type: 'importData', mode: 'replace', payload: exp.payload });
  const s = await getState(mock2);
  assert.ok(s.projects.p1);
  assert.equal(Object.keys(s.tabs).length, 2);
});
