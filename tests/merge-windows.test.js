// merge-windows.test.js — consolidate the *selected* windows into one.
//
// The dashboard derives the set of windows to merge from the tabs the user has
// multi-selected, and passes them as `windowIds`. Only those windows are
// merged; others are left untouched. The window with the most tabs becomes the
// target (fewest moves). Omitting `windowIds` merges every normal window.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

// Three windows: win1 has 2 tabs, win2 has 1, win3 has 1.
function threeWindowSetup() {
  const fixture = state({
    tabs: [
      entry({ id: 'a', url: 'https://a', liveTabId: 101, liveWindowId: 1 }),
      entry({ id: 'b', url: 'https://b', liveTabId: 102, liveWindowId: 1 }),
      entry({ id: 'c', url: 'https://c', liveTabId: 201, liveWindowId: 2 }),
      entry({ id: 'd', url: 'https://d', liveTabId: 301, liveWindowId: 3 }),
    ],
  });
  const liveTabs = [
    { id: 101, windowId: 1, url: 'https://a' },
    { id: 102, windowId: 1, url: 'https://b' },
    { id: 201, windowId: 2, url: 'https://c' },
    { id: 301, windowId: 3, url: 'https://d' },
  ];
  return { fixture, liveTabs };
}

test('merges only the selected windows into the largest one, leaving others alone', async () => {
  const { fixture, liveTabs } = threeWindowSetup();
  const mock = await boot({ fixture, liveTabs });

  // User selected tabs spanning windows 1 and 2 (not 3).
  const r = await send(mock, { type: 'mergeWindows', windowIds: [1, 2] });
  assert.equal(r.ok, true);
  assert.equal(r.windows, 2, 'only the two selected windows were considered');
  assert.equal(r.windowId, 1, 'target is the larger selected window');
  assert.equal(r.merged, 1, 'one tab moved out of window 2');

  // The window-2 tab actually moved into window 1.
  const mv = mock.calls.tabsMove;
  assert.equal(mv.length, 1);
  assert.deepEqual(mv[0].ids, [201]);
  assert.equal(mv[0].windowId, 1);
  assert.equal(mock.openTabs.get(201).windowId, 1);

  // Our entry's window pointer was updated.
  const s = await getState(mock);
  assert.equal(s.tabs.c.liveWindowId, 1);

  // Window 3 was untouched.
  assert.equal(mock.openTabs.get(301).windowId, 3);
  assert.equal(s.tabs.d.liveWindowId, 3);
});

test('selecting tabs from a single window is a no-op', async () => {
  const { fixture, liveTabs } = threeWindowSetup();
  const mock = await boot({ fixture, liveTabs });
  const r = await send(mock, { type: 'mergeWindows', windowIds: [3] });
  assert.equal(r.merged, 0);
  assert.equal(mock.calls.tabsMove.length, 0);
});

test('an empty selection merges nothing', async () => {
  const { fixture, liveTabs } = threeWindowSetup();
  const mock = await boot({ fixture, liveTabs });
  const r = await send(mock, { type: 'mergeWindows', windowIds: [] });
  assert.equal(r.merged, 0);
  assert.equal(mock.calls.tabsMove.length, 0);
});

test('omitting windowIds merges every normal window', async () => {
  const { fixture, liveTabs } = threeWindowSetup();
  const mock = await boot({ fixture, liveTabs });
  const r = await send(mock, { type: 'mergeWindows' });
  assert.equal(r.windows, 3);
  assert.equal(r.windowId, 1, 'largest window is the target');
  assert.equal(r.merged, 2, 'tabs from windows 2 and 3 moved');
  assert.equal(mock.openTabs.get(201).windowId, 1);
  assert.equal(mock.openTabs.get(301).windowId, 1);
});
