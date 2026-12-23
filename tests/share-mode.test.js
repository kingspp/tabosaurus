// share-mode.test.js — Share mode: curtain + minimize, LIVE badge, focus guard,
// refusals, search filtering, startup re-hide.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState, fire, installChrome, importBackground } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

const SECRET = 'https://secret.example/page';
const CURTAIN = 'chrome-extension://test-id/share/curtain.html';

// Window 1: normal tab `a`. Window 7 (the sensitive window): `s1` (active) and `s2`.
function setup({ settings = {}, share, windowId = 7 } = {}) {
  const fixture = state({
    projects: [{ id: 'proj', name: 'Proj', sensitive: true }],
    settings: { sensitiveWindow: true, sensitiveUrls: ['secret\\.example'], ...settings },
    sensitiveWindowId: windowId,
    ...(share ? { shareMode: share } : {}),
    tabs: [
      entry({ id: 'a', url: 'https://a.example/', liveTabId: 101, liveWindowId: 1 }),
      entry({ id: 's1', url: SECRET, liveTabId: 21, liveWindowId: 7, sensitive: true }),
      entry({ id: 's2', url: SECRET + '2', liveTabId: 22, liveWindowId: 7, sensitive: true }),
      entry({ id: 'closed', url: 'https://closed.example/', projectId: 'proj', liveTabId: null }),
    ],
  });
  const liveTabs = [
    { id: 101, windowId: 1, url: 'https://a.example/', active: true },
    { id: 21, windowId: 7, url: SECRET, active: true },
    { id: 22, windowId: 7, url: SECRET + '2' },
  ];
  return { fixture, liveTabs };
}

const minimizes = (mock, id = 7) => mock.calls.windowsUpdate.filter(u => u.id === id && u.props.state === 'minimized');

test('enter Share mode: curtain created in the sensitive window, minimized, LIVE badge', async () => {
  const mock = await boot(setup());
  assert.deepEqual(await send(mock, { type: 'setShareMode', on: true }), { ok: true, on: true });

  const curtain = mock.calls.tabsCreate.find(c => c.url === CURTAIN);
  assert.ok(curtain, 'curtain tab created');
  assert.equal(curtain.windowId, 7);
  assert.equal(curtain.active, true);
  assert.equal(minimizes(mock).length, 1);
  assert.equal(mock.winState.get(7).state, 'minimized');

  const s = await getState(mock);
  assert.deepEqual(s.shareMode, { on: true, curtainTabId: curtain.id, prevActiveTabId: 21 });
  assert.equal(mock.store.tabosaurusState.shareMode.on, true, 'persisted');

  assert.equal(mock.calls.badgeText.at(-1).text, 'LIVE');
  assert.equal(mock.calls.badgeColor.at(-1).color, '#E24B4A');
  assert.match(mock.calls.badgeTitle.at(-1).title, /Share mode on/);
});

test('exit Share mode: window restored, previous tab re-activated, curtain removed, badge reset', async () => {
  const mock = await boot(setup());
  await send(mock, { type: 'setShareMode', on: true });
  const curtainId = (await getState(mock)).shareMode.curtainTabId;
  mock.calls.tabsUpdate.length = 0;

  assert.deepEqual(await send(mock, { type: 'setShareMode', on: false }), { ok: true, on: false });
  assert.equal(mock.winState.get(7).state, 'normal');
  assert.ok(mock.calls.tabsUpdate.some(u => u.id === 21 && u.props.active === true), 'prevActiveTabId re-activated');
  assert.ok(mock.calls.tabsRemove.some(r => r.includes(curtainId)), 'curtain removed');
  assert.equal(mock.openTabs.has(curtainId), false);
  assert.deepEqual((await getState(mock)).shareMode, { on: false, curtainTabId: null, prevActiveTabId: null });
  assert.notEqual(mock.calls.badgeText.at(-1).text, 'LIVE');
});

test('toggle-share-mode command flips Share mode', async () => {
  const mock = await boot(setup());
  await fire(mock, 'command', 'toggle-share-mode');
  assert.equal((await getState(mock)).shareMode.on, true);
  await fire(mock, 'command', 'toggle-share-mode');
  assert.equal((await getState(mock)).shareMode.on, false);
});

test('focus guard re-minimizes the sensitive window only while sharing', async () => {
  const mock = await boot(setup());
  await fire(mock, 'onFocusChanged', 7);
  assert.equal(minimizes(mock).length, 0, 'not sharing: no-op');

  await send(mock, { type: 'setShareMode', on: true });
  const before = minimizes(mock).length;
  await fire(mock, 'onFocusChanged', 1);
  assert.equal(minimizes(mock).length, before, 'other windows untouched');
  await fire(mock, 'onFocusChanged', 7);
  assert.equal(minimizes(mock).length, before + 1);
});

test('focus guard lazy-loads state (fails closed when the worker just woke)', async () => {
  const mock = installChrome({ liveTabs: [{ id: 21, windowId: 7, url: SECRET }] });
  const { fixture } = setup({ share: { on: true, curtainTabId: 900, prevActiveTabId: 21 } });
  mock.store.tabosaurusState = JSON.parse(JSON.stringify(fixture));
  // Slow storage so state is still null when the event arrives (a freshly woken worker).
  const realGet = mock.chrome.storage.local.get;
  mock.chrome.storage.local.get = async (k) => { await new Promise(r => setTimeout(r, 30)); return realGet(k); };
  await importBackground();
  await fire(mock, 'onFocusChanged', 7); // no getState first
  assert.equal(minimizes(mock).length, 1);
});

test('new sensitive tab during Share mode lands in the hidden window, which stays minimized', async () => {
  const mock = await boot(setup());
  await send(mock, { type: 'setShareMode', on: true });
  const focusUpdates = () => mock.calls.windowsUpdate.filter(u => u.props.focused === true).length;
  const f0 = focusUpdates();
  mock.addOpenTab({ id: 300, windowId: 1, url: 'https://secret.example/new' });
  await fire(mock, 'onUpdated', 300, { status: 'complete' }, { id: 300, windowId: 1, url: 'https://secret.example/new', title: 'n' }); // unknown-tab branch
  assert.deepEqual(mock.calls.tabsMove.at(-1), { ids: [300], windowId: 7, index: -1 });
  assert.equal(focusUpdates(), f0, 'no window is focused while sharing');
  assert.equal(mock.winState.get(7).state, 'minimized');
  const curtainId = (await getState(mock)).shareMode.curtainTabId;
  assert.ok(mock.calls.tabsUpdate.some(u => u.id === curtainId && u.props.active === true));
});

test('focusTab / openUrl / restoreProject refuse sensitive targets while sharing', async () => {
  const mock = await boot(setup());
  // not sharing: allowed
  assert.equal((await send(mock, { type: 'focusTab', tabEntryId: 's1' })).ok, true);
  await send(mock, { type: 'setShareMode', on: true });

  const err = { ok: false, error: 'hidden-while-sharing' };
  const updates = mock.calls.tabsUpdate.length, creates = mock.calls.tabsCreate.length, wcreates = mock.calls.windowsCreate.length;
  assert.deepEqual(await send(mock, { type: 'focusTab', tabEntryId: 's1' }), err);
  assert.deepEqual(await send(mock, { type: 'openUrl', url: 'https://secret.example/anything' }), err);
  assert.deepEqual(await send(mock, { type: 'openUrl', url: SECRET }), err);
  assert.deepEqual(await send(mock, { type: 'restoreProject', projectId: 'proj' }), err);
  assert.equal(mock.calls.tabsUpdate.length, updates);
  assert.equal(mock.calls.tabsCreate.length, creates);
  assert.equal(mock.calls.windowsCreate.length, wcreates);

  // non-sensitive targets still work
  assert.equal((await send(mock, { type: 'focusTab', tabEntryId: 'a' })).ok, true);
  assert.equal((await send(mock, { type: 'openUrl', url: 'https://fine.example/' })).ok, true);
});

test('searchHistory / searchBookmarks drop sensitive results only while sharing', async () => {
  const mock = await boot(setup());
  mock.seeds.history.push(
    { url: 'https://secret.example/h', title: 'secret by regex' },
    { url: SECRET + '2#frag', title: 'same page as a sensitive entry' },
    { url: 'https://fine.example/h', title: 'fine' },
  );
  mock.seeds.bookmarks.push(
    { url: 'https://secret.example/b', title: 'secret bm' },
    { url: 'https://fine.example/b', title: 'fine bm' },
  );
  const hist = async () => (await send(mock, { type: 'searchHistory', query: 'x' })).results.map(r => r.url);
  const bms  = async () => (await send(mock, { type: 'searchBookmarks', query: 'x' })).results.map(r => r.url);

  assert.equal((await hist()).length, 3);
  assert.equal((await bms()).length, 2);

  await send(mock, { type: 'setShareMode', on: true });
  assert.deepEqual(await hist(), ['https://fine.example/h']);
  assert.deepEqual(await bms(), ['https://fine.example/b']);
});

test('Share mode without a sensitive window still shows LIVE and refuses', async () => {
  const mock = await boot(setup({ settings: { sensitiveWindow: false }, windowId: null }));
  await send(mock, { type: 'setShareMode', on: true });
  assert.equal(mock.calls.badgeText.at(-1).text, 'LIVE');
  assert.equal(mock.calls.tabsCreate.length, 0, 'no curtain without a window');
  assert.equal(mock.calls.windowsUpdate.length, 0);
  assert.equal((await send(mock, { type: 'focusTab', tabEntryId: 's1' })).error, 'hidden-while-sharing');
});

test('page indicator hides the project name while sharing a sensitive project', async () => {
  const mock = await boot(setup());
  await send(mock, { type: 'setViewedProject', projectId: 'proj' });
  assert.equal(mock.session.tabosaurusIndicator.name, 'Proj');
  await send(mock, { type: 'setShareMode', on: true });
  assert.equal(mock.session.tabosaurusIndicator.name, null);
  assert.deepEqual(Object.keys(mock.session.tabosaurusIndicator).sort(), ['color', 'enabled', 'name', 'projectId']);
});

test('startup with Share mode on re-applies curtain + minimize (fail closed)', async () => {
  const mock = await boot(setup({ share: { on: true, curtainTabId: 999, prevActiveTabId: 5 } }));
  await fire(mock, 'onStartup');
  const curtain = mock.calls.tabsCreate.find(c => c.url === CURTAIN);
  assert.ok(curtain, 'fresh curtain created (old tab id is stale)');
  assert.equal(minimizes(mock).length, 1);
  const s = await getState(mock);
  assert.equal(s.shareMode.on, true);
  assert.equal(s.shareMode.curtainTabId, curtain.id);
});

test('exit after a mid-share restart also removes the curtain Chrome restored', async () => {
  const s = setup({ share: { on: true, curtainTabId: 999, prevActiveTabId: 5 } });
  s.liveTabs.push({ id: 30, windowId: 7, url: CURTAIN }); // session restore brought the old curtain back
  const mock = await boot(s);
  await fire(mock, 'onStartup');
  const fresh = (await getState(mock)).shareMode.curtainTabId;

  await send(mock, { type: 'setShareMode', on: false });
  const removed = mock.calls.tabsRemove.flat();
  assert.ok(removed.includes(fresh), 'new curtain removed');
  assert.ok(removed.includes(30), 'restored stale curtain removed');
  assert.equal(removed.includes(21), false, 'real tabs untouched');
});

test('startup drops a dead sensitiveWindowId and adopts a window of only sensitive tabs', async () => {
  const mock = await boot(setup({ windowId: 777 })); // 777 was never created -> dead
  await fire(mock, 'onStartup');
  assert.equal((await getState(mock)).sensitiveWindowId, 7, 'window 7 holds only sensitive tracked tabs');

  const mock2 = await boot(setup({ windowId: 777, settings: { sensitiveWindow: false } }));
  await fire(mock2, 'onStartup');
  assert.equal((await getState(mock2)).sensitiveWindowId, null);
});
