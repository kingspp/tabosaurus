// sessions.test.js — "close everything safely" + project restore (the safety net).

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState } from './chrome-mock.js';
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
