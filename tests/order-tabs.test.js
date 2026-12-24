// order-tabs.test.js — orderTabs arranges each window's tabs to follow `order`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

test('orderTabs follows the given entry order; pinned first, unlisted last', async () => {
  const fixture = state({
    tabs: [
      entry({ id: 'a', url: 'https://a', liveTabId: 1, liveWindowId: 1 }),
      entry({ id: 'b', url: 'https://b', liveTabId: 2, liveWindowId: 1 }),
      entry({ id: 'c', url: 'https://c', liveTabId: 3, liveWindowId: 1 }),
      entry({ id: 'p', url: 'https://p', liveTabId: 4, liveWindowId: 1 }),
    ],
  });
  const liveTabs = [1, 2, 3, 4, 5].map(id => ({ id, windowId: 1, url: `https://x${id}`, pinned: id === 4 }));
  const mock = await boot({ fixture, liveTabs });

  const r = await send(mock, { type: 'orderTabs', order: ['c', 'a', 'b', 'p'] });
  assert.equal(r.ok, true);
  assert.equal(r.windows, 1);
  const mv = mock.calls.tabsMove;
  assert.equal(mv.length, 1);
  assert.equal(mv[0].windowId, 1);
  assert.deepEqual(mv[0].ids, [4, 3, 1, 2, 5]); // pinned 4, then c a b, untracked 5 last
});

test('orderTabs is a no-op when already in order', async () => {
  const fixture = state({ tabs: [
    entry({ id: 'a', url: 'https://a', liveTabId: 1, liveWindowId: 1 }),
    entry({ id: 'b', url: 'https://b', liveTabId: 2, liveWindowId: 1 }),
  ] });
  const mock = await boot({ fixture, liveTabs: [1, 2].map(id => ({ id, windowId: 1, url: `https://x${id}` })) });
  const r = await send(mock, { type: 'orderTabs', order: ['a', 'b'] });
  assert.equal(r.windows, 0);
  assert.equal(mock.calls.tabsMove.length, 0);
});
