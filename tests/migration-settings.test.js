// migration-settings.test.js — one-time history-split migration + settings + load invariants.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

test('updateSettings merges over existing settings', async () => {
  const mock = await boot();
  await send(mock, { type: 'updateSettings', settings: { keepThreshold: 5, theme: 'dark' } });
  const s = await getState(mock);
  assert.equal(s.settings.keepThreshold, 5);
  assert.equal(s.settings.theme, 'dark');
  assert.equal(s.settings.routingMode, 'project', 'untouched defaults preserved (active-project is the default)');
});

test('updateSettings clamps keepThreshold to a valid integer', async () => {
  const mock = await boot();
  await send(mock, { type: 'updateSettings', settings: { keepThreshold: 999 } });
  assert.equal((await getState(mock)).settings.keepThreshold, 20, 'clamped to max');
  await send(mock, { type: 'updateSettings', settings: { keepThreshold: 0 } });
  assert.equal((await getState(mock)).settings.keepThreshold, 1, 'clamped to min');
  await send(mock, { type: 'updateSettings', settings: { keepThreshold: 'abc' } });
  assert.equal((await getState(mock)).settings.keepThreshold, 3, 'falls back to default on garbage');
});

test('one-time routing migration flips legacy Inbox-first installs to active-project', async () => {
  // Legacy install: explicitly Inbox-first, no migration flag yet.
  const fix = state({ settings: { routingMode: 'inbox' } });
  delete fix.routingDefaultV2;
  const mock = await boot({ fixture: fix });
  const s = await getState(mock);
  assert.equal(s.settings.routingMode, 'project', 'flipped to active-project once');
  assert.equal(s.routingDefaultV2, true, 'migration marked done');
});

test('routing migration runs only once — respects a later switch back to Inbox', async () => {
  // User already migrated, then deliberately chose Inbox-first again.
  const fix = state({ settings: { routingMode: 'inbox' } });
  fix.routingDefaultV2 = true;
  const mock = await boot({ fixture: fix });
  assert.equal((await getState(mock)).settings.routingMode, 'inbox', 'choice preserved');
});

test('loadState always guarantees an Inbox even if the stored state lacks one', async () => {
  // Simulate a corrupted/old state with no inbox project.
  const fix = state({});
  delete fix.projects.inbox;
  fix.projectOrder = [];
  const mock = await boot({ fixture: fix });
  const s = await getState(mock);
  assert.ok(s.projects.inbox, 'inbox re-created');
  assert.equal(s.projectOrder[0], 'inbox');
});

test('migrateHistorySplit dedupes saved Inbox entries by normalized URL and seeds frequency', async () => {
  // Two saved Inbox entries that normalize to the same URL (trailing slash + hash).
  const fix = state({
    migratedHistorySplit: false,
    tabs: [
      entry({ id: 'old1', url: 'https://x.com/a',  liveTabId: null, projectId: 'inbox', lastActiveAt: 100 }),
      entry({ id: 'old2', url: 'https://x.com/a/#frag', liveTabId: null, projectId: 'inbox', lastActiveAt: 200 }),
    ],
  });
  const mock = await boot({ fixture: fix });
  const s = await getState(mock);

  const survivors = Object.values(s.tabs);
  assert.equal(survivors.length, 1, 'collapsed to a single entry per URL');
  assert.equal(survivors[0].id, 'old2', 'kept the most recently active');

  // Frequency seeded from BOTH original entries (evidence the URL was opened).
  assert.equal(s.urlStats['https://x.com/a'].count, 2);
  assert.equal(s.migratedHistorySplit, true, 'migration marked done');
});

test('migration leaves deliberately-filed (non-inbox) entries alone', async () => {
  const fix = state({
    migratedHistorySplit: false,
    projects: [{ id: 'p1', name: 'Work' }],
    tabs: [
      entry({ id: 'k1', url: 'https://x.com/a', liveTabId: null, projectId: 'p1', lastActiveAt: 100 }),
      entry({ id: 'k2', url: 'https://x.com/a', liveTabId: null, projectId: 'p1', lastActiveAt: 200 }),
    ],
  });
  const mock = await boot({ fixture: fix });
  const s = await getState(mock);
  // Both kept — dedupe only collapses Inbox entries, not project-filed ones.
  assert.equal(Object.keys(s.tabs).length, 2);
});
