// tab-actions.test.js — focusTab, closeTab, bulkCloseTabs, removeTabEntries.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

test('focusTab activates an already-open tab instead of duplicating it', async () => {
  const fix = state({ tabs: [entry({ id: 't1', url: 'https://a', liveTabId: 55, liveWindowId: 3 })] });
  const mock = await boot({ fixture: fix, liveTabs: [{ id: 55, windowId: 3, url: 'https://a' }] });
  const r = await send(mock, { type: 'focusTab', tabEntryId: 't1' });
  assert.equal(r.action, 'focused');
  assert.ok(mock.calls.tabsUpdate.some(c => c.id === 55 && c.props.active === true));
  assert.equal(mock.calls.tabsCreate.length, 0, 'no duplicate tab opened');
});

test('focusTab opens a fresh tab when the entry is not live', async () => {
  const fix = state({ tabs: [entry({ id: 't1', url: 'https://a', liveTabId: null })] });
  const mock = await boot({ fixture: fix });
  const r = await send(mock, { type: 'focusTab', tabEntryId: 't1' });
  assert.equal(r.action, 'opened');
  assert.equal(mock.calls.tabsCreate.length, 1);
  assert.equal(mock.calls.tabsCreate[0].url, 'https://a');
  const s = await getState(mock);
  assert.notEqual(s.tabs.t1.liveTabId, null, 'entry is now linked to the new tab');
});

test('closeTab closes the live tab but keeps the entry detached', async () => {
  const fix = state({ tabs: [entry({ id: 't1', liveTabId: 70, liveWindowId: 1 })] });
  const mock = await boot({ fixture: fix, liveTabs: [{ id: 70, windowId: 1, url: 'https://a' }] });
  await send(mock, { type: 'closeTab', tabEntryId: 't1' });
  assert.ok(mock.calls.tabsRemove.flat().includes(70));
  const s = await getState(mock);
  assert.equal(s.tabs.t1.liveTabId, null);
});

test('bulkCloseTabs detaches and marks entries kept, closing their live tabs', async () => {
  const fix = state({
    tabs: [
      entry({ id: 't1', liveTabId: 70, liveWindowId: 1 }),
      entry({ id: 't2', liveTabId: 71, liveWindowId: 1 }),
    ],
  });
  const mock = await boot({ fixture: fix, liveTabs: [{ id: 70, windowId: 1, url: 'u' }, { id: 71, windowId: 1, url: 'u2' }] });
  await send(mock, { type: 'bulkCloseTabs', tabEntryIds: ['t1', 't2'] });
  const removed = mock.calls.tabsRemove.flat();
  assert.ok(removed.includes(70) && removed.includes(71));
  const s = await getState(mock);
  // Entries survive (explicit bulk close is a deliberate "save", not a prune).
  assert.equal(s.tabs.t1.kept, true);
  assert.equal(s.tabs.t2.kept, true);
  assert.equal(s.tabs.t1.liveTabId, null);
});

test('removeTabEntries deletes entries entirely', async () => {
  const fix = state({ tabs: [entry({ id: 't1', liveTabId: 70, liveWindowId: 1 }), entry({ id: 't2' })] });
  const mock = await boot({ fixture: fix, liveTabs: [{ id: 70, windowId: 1, url: 'u' }] });
  await send(mock, { type: 'removeTabEntries', tabEntryIds: ['t1', 't2'] });
  assert.ok(mock.calls.tabsRemove.flat().includes(70));
  const s = await getState(mock);
  assert.deepEqual(Object.keys(s.tabs), []);
});
