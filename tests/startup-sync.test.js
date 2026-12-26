// startup-sync.test.js — syncLiveTabs (run by onStartup) reconciles Chrome's
// open tabs with saved entries. Covers both paths: tabs whose id is unknown
// (a real restart hands out new ids) and tabs whose id is already tracked.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, fire, getState } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

const U1 = 'https://u1.test/a';
const U2 = 'https://u2.test/b';

async function startup(tabs, liveTabs) {
  const mock = await boot({ fixture: state({ tabs }), liveTabs });
  await fire(mock, 'onStartup');
  return getState(mock);
}

test('new tab id reuses the closed entry for its URL (most recently active wins)', async () => {
  const s = await startup(
    [entry({ id: 'old', url: U1, lastActiveAt: 5 }), entry({ id: 'recent', url: U1, lastActiveAt: 9 })],
    [{ id: 500, windowId: 1, url: U1, title: 'T' }],
  );
  assert.equal(s.tabs.recent.liveTabId, 500);
  assert.equal(s.tabs.old.liveTabId, null);
  assert.equal(Object.keys(s.tabs).length, 2);
});

test('known live tab absorbs closed duplicates; other URLs survive', async () => {
  const s = await startup(
    [
      entry({ id: 'live', url: U1, liveTabId: 100, liveWindowId: 1 }),
      entry({ id: 'dupA', url: U1 }),
      entry({ id: 'dupB', url: U1 + '#frag' }),
      entry({ id: 'other', url: U2 }),
    ],
    [{ id: 100, windowId: 1, url: U1, title: 'T' }],
  );
  assert.deepEqual(Object.keys(s.tabs).sort(), ['live', 'other']);
});

test('two open tabs on one URL with one closed candidate: first reuses, second is new', async () => {
  const s = await startup(
    [entry({ id: 'closed', url: U1 })],
    [{ id: 500, windowId: 1, url: U1, title: 'A' }, { id: 501, windowId: 1, url: U1, title: 'B' }],
  );
  const all = Object.values(s.tabs);
  assert.equal(all.length, 2);
  assert.equal(s.tabs.closed.liveTabId, 500);
  assert.deepEqual(all.map(t => t.liveTabId).sort(), [500, 501]);
});

test('entry whose Chrome tab is gone gets liveTabId null', async () => {
  const s = await startup(
    [entry({ id: 'gone', url: U1, liveTabId: 100, liveWindowId: 1 })],
    [],
  );
  assert.equal(s.tabs.gone.liveTabId, null);
  assert.equal(s.tabs.gone.liveWindowId, null);
});
