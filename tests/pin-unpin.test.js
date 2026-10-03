// pin-unpin.test.js — pin and unpin tabs

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

test('pinTab marks a tab as pinned and persists', async () => {
  const fix = state({ tabs: [entry({ id: 't1', url: 'https://a', pinned: false })] });
  const mock = await boot({ fixture: fix });
  await send(mock, { type: 'pinTab', tabEntryId: 't1' });
  const s = await getState(mock);
  assert.equal(s.tabs.t1.pinned, true);
});

test('unpinTab removes pinned status and persists', async () => {
  const fix = state({ tabs: [entry({ id: 't1', url: 'https://a', pinned: true })] });
  const mock = await boot({ fixture: fix });
  await send(mock, { type: 'unpinTab', tabEntryId: 't1' });
  const s = await getState(mock);
  assert.equal(s.tabs.t1.pinned, false);
});

test('pinTab on a non-existent tab entry does nothing', async () => {
  const fix = state({ tabs: [entry({ id: 't1', pinned: false })] });
  const mock = await boot({ fixture: fix });
  const r = await send(mock, { type: 'pinTab', tabEntryId: 'nonexistent' });
  assert.equal(r.ok, true);
  const s = await getState(mock);
  assert.equal(s.tabs.t1.pinned, false);
});

test('unpinTab on a non-existent tab entry does nothing', async () => {
  const fix = state({ tabs: [entry({ id: 't1', pinned: true })] });
  const mock = await boot({ fixture: fix });
  const r = await send(mock, { type: 'unpinTab', tabEntryId: 'nonexistent' });
  assert.equal(r.ok, true);
  const s = await getState(mock);
  assert.equal(s.tabs.t1.pinned, true);
});

test('multiple tabs can be pinned independently', async () => {
  const fix = state({
    tabs: [
      entry({ id: 't1', pinned: false }),
      entry({ id: 't2', pinned: false }),
      entry({ id: 't3', pinned: false }),
    ],
  });
  const mock = await boot({ fixture: fix });
  await send(mock, { type: 'pinTab', tabEntryId: 't1' });
  await send(mock, { type: 'pinTab', tabEntryId: 't3' });
  const s = await getState(mock);
  assert.equal(s.tabs.t1.pinned, true);
  assert.equal(s.tabs.t2.pinned, false);
  assert.equal(s.tabs.t3.pinned, true);
});

test('pinTab works on a tab that existed in state before pinning was added (no pinned property)', async () => {
  // Simulates the "existing tabs" bug: overlay rendered tabs that lacked the
  // pin button because they were created before the pinned field was introduced.
  // background.js must handle a tab entry where pinned is undefined.
  const tab = entry({ id: 't1', url: 'https://existing.example.com' });
  delete tab.pinned; // strip the field to mimic a pre-migration storage entry
  const fix = state({ tabs: [tab] });
  const mock = await boot({ fixture: fix });
  const r = await send(mock, { type: 'pinTab', tabEntryId: 't1' });
  assert.equal(r.ok, true);
  const s = await getState(mock);
  assert.equal(s.tabs.t1.pinned, true, 'existing tab should be pinnable even without prior pinned field');
});

test('pinned status is independent of live/saved state', async () => {
  const fix = state({
    tabs: [
      entry({ id: 't1', liveTabId: 50, pinned: false }),
      entry({ id: 't2', liveTabId: null, pinned: false }),
    ],
  });
  const mock = await boot({
    fixture: fix,
    liveTabs: [{ id: 50, windowId: 1, url: 'https://a' }],
  });
  await send(mock, { type: 'pinTab', tabEntryId: 't1' });
  await send(mock, { type: 'pinTab', tabEntryId: 't2' });
  const s = await getState(mock);
  assert.equal(s.tabs.t1.pinned, true);
  assert.equal(s.tabs.t1.liveTabId, 50);
  assert.equal(s.tabs.t2.pinned, true);
  assert.equal(s.tabs.t2.liveTabId, null);
});
