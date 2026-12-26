// onupdated-saves.test.js — onUpdated should schedule a (debounced) save only
// when something persisted changed; status-only churn must not rewrite storage.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, getState, fire } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

const DEBOUNCE_WAIT = 500; // schedSave debounces 400 ms
const settle = () => new Promise(r => setTimeout(r, DEBOUNCE_WAIT));

// A known live entry whose load is already timed and whose derived fields are
// settled, so a repeat update has nothing new to persist.
async function bootSettled() {
  const mock = await boot({ fixture: state({
    tabs: [entry({ id: 't1', url: 'https://a.com/x', title: 'A', liveTabId: 1, liveWindowId: 1, firstLoadMs: 100, _countedUrl: 'https://a.com/x' })],
  }) });
  const tab = { id: 1, windowId: 1, url: 'https://a.com/x', title: 'A' };
  await fire(mock, 'onUpdated', 1, { title: 'A' }, tab); // let derived fields settle
  await settle();
  mock.calls.storageSet.length = 0;
  return { mock, tab };
}

test('a status-only update on a known, timed entry does not write', async () => {
  const { mock, tab } = await bootSettled();
  await fire(mock, 'onUpdated', 1, { status: 'loading' }, tab);
  await fire(mock, 'onUpdated', 1, { status: 'complete' }, tab);
  await settle();
  assert.equal(mock.calls.storageSet.length, 0);
});

test('a title change writes', async () => {
  const { mock, tab } = await bootSettled();
  await fire(mock, 'onUpdated', 1, { title: 'B' }, { ...tab, title: 'B' });
  await settle();
  assert.equal(mock.calls.storageSet.length, 1);
  assert.equal(mock.store.tabosaurusState.tabs.t1.title, 'B');
});

test('a url change writes and counts one open', async () => {
  const { mock, tab } = await bootSettled();
  await fire(mock, 'onUpdated', 1, { url: 'https://a.com/y' }, { ...tab, url: 'https://a.com/y' });
  await settle();
  assert.equal(mock.calls.storageSet.length, 1);
  assert.equal((await getState(mock)).urlStats['https://a.com/y'].count, 1);
});

test('a favicon change writes', async () => {
  const { mock, tab } = await bootSettled();
  await fire(mock, 'onUpdated', 1, { favIconUrl: 'https://a.com/f.ico' }, { ...tab, favIconUrl: 'https://a.com/f.ico' });
  await settle();
  assert.equal(mock.calls.storageSet.length, 1);
});

test('the first load completion that sets firstLoadMs writes', async () => {
  const mock = await boot({ fixture: state({
    tabs: [entry({ id: 't1', url: 'https://a.com/x', title: 'A', liveTabId: 1, liveWindowId: 1, firstLoadMs: null, _countedUrl: 'https://a.com/x' })],
  }) });
  const tab = { id: 1, windowId: 1, url: 'https://a.com/x', title: 'A' };
  await fire(mock, 'onUpdated', 1, { title: 'A' }, tab);
  await settle();
  mock.calls.storageSet.length = 0;
  await fire(mock, 'onUpdated', 1, { status: 'loading' }, tab);
  await fire(mock, 'onUpdated', 1, { status: 'complete' }, tab);
  await settle();
  assert.equal(mock.calls.storageSet.length, 1);
  assert.ok(mock.store.tabosaurusState.tabs.t1.firstLoadMs !== null);
});
