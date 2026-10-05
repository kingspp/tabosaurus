// sessions.test.js — "close everything safely" + project restore (the safety net).

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState, fire } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

test('closeSafely snapshots window layout, detaches every entry, closes tabs', async () => {
  const fix = state({
    projects: [{ id: 'p1', name: 'Work' }],
    tabs: [
      entry({ id: 't1', projectId: 'p1', url: 'https://a', liveTabId: 200, liveWindowId: 1 }),
      entry({ id: 't2', projectId: 'p1', url: 'https://b', liveTabId: 201, liveWindowId: 1 }),
    ],
  });
  const mock = await boot({
    fixture: fix,
    liveTabs: [{ id: 200, windowId: 1, url: 'https://a' }, { id: 201, windowId: 1, url: 'https://b' }],
  });
  await send(mock, { type: 'closeSafely' });
  const s = await getState(mock);

  // Layout captured for the project so it can be restored intact.
  assert.ok(s.windowLayouts.p1, 'layout snapshot stored for p1');
  const win = s.windowLayouts.p1.windows[0];
  assert.deepEqual(win.tabIds.sort(), ['t1', 't2']);
  assert.ok(win.bounds, 'window bounds captured');

  // Every entry detached, every live tab closed.
  assert.equal(s.tabs.t1.liveTabId, null);
  assert.equal(s.tabs.t2.liveTabId, null);
  const removed = mock.calls.tabsRemove.flat();
  assert.ok(removed.includes(200) && removed.includes(201));
});

test('restoreProject (lazy, default) reopens just the first tab', async () => {
  const fix = state({
    projects: [{ id: 'p1', name: 'Work' }],
    tabs: [
      entry({ id: 't1', projectId: 'p1', url: 'https://a', liveTabId: null }),
      entry({ id: 't2', projectId: 'p1', url: 'https://b', liveTabId: null }),
    ],
  });
  const mock = await boot({ fixture: fix });
  await send(mock, { type: 'restoreProject', projectId: 'p1' });
  assert.equal(mock.calls.tabsCreate.length, 1, 'lazy restore opens one tab');
  assert.equal(mock.calls.windowsCreate.length, 0);
});

test('restoreProject rebuilds saved window layout when one exists', async () => {
  const fix = state({
    projects: [{ id: 'p1', name: 'Work' }],
    tabs: [
      entry({ id: 't1', projectId: 'p1', url: 'https://a', liveTabId: null }),
      entry({ id: 't2', projectId: 'p1', url: 'https://b', liveTabId: null }),
    ],
    windowLayouts: {
      p1: { windows: [{ tabIds: ['t1', 't2'], bounds: { left: 0, top: 0, width: 800, height: 600 } }] },
    },
  });
  const mock = await boot({ fixture: fix });
  await send(mock, { type: 'restoreProject', projectId: 'p1' });
  assert.equal(mock.calls.windowsCreate.length, 1, 'one window recreated from layout');
  const w = mock.calls.windowsCreate[0];
  assert.deepEqual(w.url, ['https://a', 'https://b']);
  assert.equal(w.width, 800);
  const s = await getState(mock);
  assert.notEqual(s.tabs.t1.liveTabId, null, 'entries relinked to restored tabs');
});

test('restoreProject records restore timing on lazy restore', async () => {
  const fix = state({
    projects: [{ id: 'p1', name: 'Work' }],
    tabs: [entry({ id: 't1', projectId: 'p1', url: 'https://a', liveTabId: null, firstLoadMs: 800 })],
  });
  const mock = await boot({ fixture: fix });
  await send(mock, { type: 'restoreProject', projectId: 'p1' });

  // One tab was opened; get its chrome id
  assert.equal(mock.calls.tabsCreate.length, 1);
  const s0 = await getState(mock);
  const newTabId = s0.tabs.t1.liveTabId;
  assert.notEqual(newTabId, null);

  // Simulate the tab finishing its load
  await fire(mock, 'onUpdated', newTabId, { status: 'complete' }, { id: newTabId, windowId: 1, url: 'https://a', title: 'A' });

  const s = await getState(mock);
  assert.equal(s.tabs.t1.restoreCount, 1, 'restoreCount incremented');
  assert.ok(s.tabs.t1.restoreLoadMs != null, 'restoreLoadMs recorded');
});

test('a lazily-restored (discarded) tab times its load from activation, not from the restore click', async () => {
  const fix = state({
    projects: [{ id: 'p1', name: 'Work' }],
    tabs: [
      entry({ id: 't1', projectId: 'p1', url: 'https://a', liveTabId: null, firstLoadMs: 900 }),
      entry({ id: 't2', projectId: 'p1', url: 'https://b', liveTabId: null, firstLoadMs: 900 }),
    ],
    windowLayouts: { p1: { windows: [{ tabIds: ['t1', 't2'], bounds: null }] } },
  });
  const mock = await boot({ fixture: fix });
  const realNow = Date.now;
  const t0 = realNow();
  Date.now = () => t0;
  try {
    await send(mock, { type: 'restoreProject', projectId: 'p1' });
    const id = (await getState(mock)).tabs.t2.liveTabId;
    Date.now = () => t0 + 60 * 60 * 1000;          // user clicks the tab an hour later
    await fire(mock, 'onUpdated', id, { status: 'loading' }, { id, windowId: 1, url: 'https://b', title: 'B' });
    Date.now = () => t0 + 60 * 60 * 1000 + 300;
    await fire(mock, 'onUpdated', id, { status: 'complete' }, { id, windowId: 1, url: 'https://b', title: 'B' });
  } finally { Date.now = realNow; }
  const s = await getState(mock);
  assert.equal(s.tabs.t2.restoreCount, 1);
  assert.equal(s.tabs.t2.restoreLoadMs, 300, 'idle time before activation is not counted as load time');
});

test('restoreProject discards background tabs when rebuilding a window layout (lazyRestore default on)', async () => {
  const fix = state({
    projects: [{ id: 'p1', name: 'Work' }],
    tabs: [
      entry({ id: 't1', projectId: 'p1', url: 'https://a', liveTabId: null }),
      entry({ id: 't2', projectId: 'p1', url: 'https://b', liveTabId: null }),
      entry({ id: 't3', projectId: 'p1', url: 'https://c', liveTabId: null }),
    ],
    windowLayouts: {
      p1: { windows: [{ tabIds: ['t1', 't2', 't3'], bounds: null }] },
    },
  });
  const mock = await boot({ fixture: fix });
  await send(mock, { type: 'restoreProject', projectId: 'p1' });

  const s = await getState(mock);
  const focusedId = s.tabs.t1.liveTabId; // first tab in the window — the one Chrome focuses
  // Every tab but the focused one should be discarded immediately, so Chrome
  // never has to fully load (and Memory Saver never has to reclaim) tabs the
  // user isn't looking at yet.
  assert.deepEqual(mock.calls.tabsDiscard.sort(), [s.tabs.t2.liveTabId, s.tabs.t3.liveTabId].sort());
  assert.ok(!mock.calls.tabsDiscard.includes(focusedId), 'the focused tab is left loaded');
});

test('restoreProject records restore timing for all tabs in window layout', async () => {
  const fix = state({
    projects: [{ id: 'p1', name: 'Work' }],
    tabs: [
      entry({ id: 't1', projectId: 'p1', url: 'https://a', liveTabId: null, firstLoadMs: 900 }),
      entry({ id: 't2', projectId: 'p1', url: 'https://b', liveTabId: null, firstLoadMs: 700 }),
    ],
    windowLayouts: {
      p1: { windows: [{ tabIds: ['t1', 't2'], bounds: null }] },
    },
  });
  const mock = await boot({ fixture: fix });
  await send(mock, { type: 'restoreProject', projectId: 'p1' });

  const s0 = await getState(mock);
  const id1 = s0.tabs.t1.liveTabId;
  const id2 = s0.tabs.t2.liveTabId;
  assert.notEqual(id1, null);
  assert.notEqual(id2, null);

  await fire(mock, 'onUpdated', id1, { status: 'complete' }, { id: id1, windowId: 1, url: 'https://a', title: 'A' });
  // t2 was discarded (lazyRestore) — Chrome reloads it on activation: loading → complete.
  await fire(mock, 'onUpdated', id2, { status: 'loading' }, { id: id2, windowId: 1, url: 'https://b', title: 'B' });
  await fire(mock, 'onUpdated', id2, { status: 'complete' }, { id: id2, windowId: 1, url: 'https://b', title: 'B' });

  const s = await getState(mock);
  assert.equal(s.tabs.t1.restoreCount, 1, 't1 restoreCount');
  assert.ok(s.tabs.t1.restoreLoadMs != null, 't1 restoreLoadMs');
  assert.equal(s.tabs.t2.restoreCount, 1, 't2 restoreCount');
  assert.ok(s.tabs.t2.restoreLoadMs != null, 't2 restoreLoadMs');
});

// ── parkProject (close one project's tabs, leave everything else alone) ────

test('parkProject keeps entries, closes only that project\'s tabs, leaves others open, writes layout', async () => {
  const fix = state({
    projects: [{ id: 'p1', name: 'Work' }, { id: 'p2', name: 'Other' }],
    tabs: [
      entry({ id: 't1', projectId: 'p1', url: 'https://a', liveTabId: 200, liveWindowId: 1 }),
      entry({ id: 't2', projectId: 'p1', url: 'https://b', liveTabId: 201, liveWindowId: 1 }),
      entry({ id: 't3', projectId: 'p2', url: 'https://c', liveTabId: 300, liveWindowId: 2 }),
    ],
  });
  const mock = await boot({
    fixture: fix,
    liveTabs: [
      { id: 200, windowId: 1, url: 'https://a' },
      { id: 201, windowId: 1, url: 'https://b' },
      { id: 300, windowId: 2, url: 'https://c' },
    ],
  });
  await send(mock, { type: 'parkProject', projectId: 'p1' });
  const s = await getState(mock);

  assert.ok(s.windowLayouts.p1, 'layout snapshot stored for p1');
  assert.deepEqual(s.windowLayouts.p1.windows[0].tabIds.sort(), ['t1', 't2']);

  assert.ok(s.tabs.t1, 'entry kept, not discarded');
  assert.ok(s.tabs.t2, 'entry kept, not discarded');
  assert.equal(s.tabs.t1.liveTabId, null);
  assert.equal(s.tabs.t2.liveTabId, null);

  assert.notEqual(s.tabs.t3.liveTabId, null, "other project's tab left open");
  const removed = mock.calls.tabsRemove.flat();
  assert.ok(removed.includes(200) && removed.includes(201));
  assert.ok(!removed.includes(300), "other project's tab not closed");
});

test('parkProject keeps Inbox entries even below the keep-worthy frequency threshold', async () => {
  const fix = state({
    tabs: [entry({ id: 't1', projectId: 'inbox', url: 'https://a', liveTabId: 200, liveWindowId: 1 })],
    urlStats: { 'https://a': { count: 1, lastOpenedAt: 1 } },
  });
  const mock = await boot({ fixture: fix, liveTabs: [{ id: 200, windowId: 1, url: 'https://a' }] });
  await send(mock, { type: 'parkProject', projectId: 'inbox' });
  const s = await getState(mock);
  assert.ok(s.tabs.t1, 'Inbox entry kept despite being below keepThreshold');
  assert.equal(s.tabs.t1.liveTabId, null);
});

test('restoreProject reopens tabs parked via parkProject', async () => {
  const fix = state({
    projects: [{ id: 'p1', name: 'Work' }],
    tabs: [
      entry({ id: 't1', projectId: 'p1', url: 'https://a', liveTabId: 200, liveWindowId: 1 }),
      entry({ id: 't2', projectId: 'p1', url: 'https://b', liveTabId: 201, liveWindowId: 1 }),
    ],
  });
  const mock = await boot({
    fixture: fix,
    liveTabs: [{ id: 200, windowId: 1, url: 'https://a' }, { id: 201, windowId: 1, url: 'https://b' }],
  });
  await send(mock, { type: 'parkProject', projectId: 'p1' });
  await send(mock, { type: 'restoreProject', projectId: 'p1' });
  const s = await getState(mock);
  assert.notEqual(s.tabs.t1.liveTabId, null, 'tab reopened');
  assert.notEqual(s.tabs.t2.liveTabId, null, 'tab reopened');
  assert.equal(mock.calls.windowsCreate.length, 1, 'layout-based window recreated');
});

test('restoreProject is a no-op when the project has no closed tabs', async () => {
  const fix = state({
    projects: [{ id: 'p1', name: 'Work' }],
    tabs: [entry({ id: 't1', projectId: 'p1', liveTabId: 9, liveWindowId: 1 })],
  });
  const mock = await boot({ fixture: fix, liveTabs: [{ id: 9, windowId: 1, url: 'u' }] });
  const r = await send(mock, { type: 'restoreProject', projectId: 'p1' });
  assert.equal(r.ok, true);
  assert.equal(mock.calls.tabsCreate.length, 0);
  assert.equal(mock.calls.windowsCreate.length, 0);
});
