// sensitive.test.js — sensitive flag derivation, the dedicated sensitive window
// (routing / assign / settings sweep / merge), markers, and keep-vs-discard.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState, fire } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

const SECRET = 'https://secret.example/page';

// Two tabs in window 1: `a` (normal) and `s` (SECRET), plus a `proj` project.
function setup(settings = {}, extra = {}) {
  const fixture = state({
    projects: [{ id: 'proj', name: 'Proj' }],
    tabs: [
      entry({ id: 'a', url: 'https://a.example/', liveTabId: 101, liveWindowId: 1 }),
      entry({ id: 's', url: SECRET, liveTabId: 102, liveWindowId: 1 }),
      entry({ id: 'p', url: 'https://p.example/', projectId: 'proj', liveTabId: 103, liveWindowId: 1 }),
    ],
    settings,
    ...extra,
  });
  const liveTabs = [
    { id: 101, windowId: 1, url: 'https://a.example/', active: true },
    { id: 102, windowId: 1, url: SECRET },
    { id: 103, windowId: 1, url: 'https://p.example/' },
  ];
  return { fixture, liveTabs };
}

test('entry.sensitive follows the project flag (set and clear)', async () => {
  const mock = await boot(setup());
  assert.equal((await send(mock, { type: 'setProjectSensitive', projectId: 'nope', sensitive: true })).ok, false);

  assert.deepEqual(await send(mock, { type: 'setProjectSensitive', projectId: 'proj', sensitive: true }), { ok: true });
  let s = await getState(mock);
  assert.equal(s.tabs.p.sensitive, true);
  assert.equal(s.tabs.a.sensitive, false);
  assert.equal(s.projects.proj.sensitive, true);

  await send(mock, { type: 'setProjectSensitive', projectId: 'proj', sensitive: false });
  s = await getState(mock);
  assert.equal(s.tabs.p.sensitive, false);
});

test('entry.sensitive follows sensitiveUrls regex; invalid patterns are dropped', async () => {
  const mock = await boot(setup());
  await send(mock, { type: 'updateSettings', settings: { sensitiveUrls: ['secret\\.example', '(unclosed', '  '] } });
  const s = await getState(mock);
  assert.deepEqual(s.settings.sensitiveUrls, [{ type: 'regex', value: 'secret\\.example', enabled: true }]);
  assert.equal(s.tabs.s.sensitive, true);
  assert.equal(s.tabs.a.sensitive, false);
});

test('entry.spotlightHidden follows spotlightHideUrls and clears when the rule is removed', async () => {
  const mock = await boot(setup());
  await send(mock, { type: 'updateSettings', settings: { spotlightHideUrls: [{ type: 'domain', value: 'secret.example', enabled: true }] } });
  let s = await getState(mock);
  assert.equal(s.tabs.s.spotlightHidden, true);
  assert.equal(s.tabs.a.spotlightHidden, false);
  assert.equal(s.tabs.s.sensitive, false);
  await send(mock, { type: 'updateSettings', settings: { spotlightHideUrls: [] } });
  s = await getState(mock);
  assert.equal(s.tabs.s.spotlightHidden, false);
});

test('a new tab entry is flagged on creation and on URL change', async () => {
  const mock = await boot(setup({ sensitiveUrls: ['secret\\.example'] }));
  mock.addOpenTab({ id: 200, windowId: 1, url: SECRET });
  await fire(mock, 'onCreated', { id: 200, windowId: 1, url: SECRET, title: 't' });
  let s = await getState(mock);
  const created = Object.values(s.tabs).find(e => e.liveTabId === 200);
  assert.equal(created.sensitive, true);

  // existing tab navigates onto a sensitive URL
  await fire(mock, 'onUpdated', 101, { url: 'https://secret.example/x' }, { id: 101, windowId: 1, url: 'https://secret.example/x' });
  s = await getState(mock);
  assert.equal(s.tabs.a.sensitive, true);
});

test('getTabMarker answers by sender tab id and honors sensitiveMarkers', async () => {
  const mock = await boot(setup({ sensitiveUrls: ['secret\\.example'] }));
  await send(mock, { type: 'updateSettings', settings: {} }); // forces recompute path to be harmless
  const ask = id => send(mock, { type: 'getTabMarker' }, { id: 'x', tab: { id } });
  assert.deepEqual(await ask(102), { ok: true, sensitive: true });
  assert.deepEqual(await ask(101), { ok: true, sensitive: false });
  assert.deepEqual(await send(mock, { type: 'getTabMarker' }), { ok: true, sensitive: false });
  await send(mock, { type: 'updateSettings', settings: { sensitiveMarkers: false } });
  assert.deepEqual(await ask(102), { ok: true, sensitive: false });
});

test('marker pushes go to the live tab only when the effective value changes', async () => {
  const mock = await boot(setup());
  await send(mock, { type: 'setProjectSensitive', projectId: 'proj', sensitive: true });
  assert.deepEqual(mock.calls.tabsSendMessage, [{ id: 103, msg: { type: 'tabosaurusMarker', sensitive: true } }]);
  mock.calls.tabsSendMessage.length = 0;
  await send(mock, { type: 'updateSettings', settings: { sensitiveMarkers: false } });
  assert.deepEqual(mock.calls.tabsSendMessage, [{ id: 103, msg: { type: 'tabosaurusMarker', sensitive: false } }]);
});

test('toggleSensitiveSite adds then removes a host pattern; rejects non-http(s)', async () => {
  const mock = await boot(setup());
  const r1 = await send(mock, { type: 'toggleSensitiveSite', url: 'https://secret.example/some/path?q=1' });
  assert.deepEqual(r1, { ok: true, added: true, pattern: 'secret.example' });
  let s = await getState(mock);
  assert.deepEqual(s.settings.sensitiveUrls, [{ type: 'domain', value: 'secret.example', enabled: true }]);
  assert.equal(s.tabs.s.sensitive, true);

  const r2 = await send(mock, { type: 'toggleSensitiveSite', url: 'https://secret.example/' });
  assert.equal(r2.added, false);
  s = await getState(mock);
  assert.deepEqual(s.settings.sensitiveUrls, []);
  assert.equal(s.tabs.s.sensitive, false);

  assert.equal((await send(mock, { type: 'toggleSensitiveSite', url: 'chrome://settings' })).ok, false);
  assert.equal((await send(mock, { type: 'toggleSensitiveSite', url: 'not a url' })).ok, false);
});

// ── Routing ────────────────────────────────────────────────────────────────

test('routing: first sensitive tab creates the window, later tabs are moved into it', async () => {
  const mock = await boot(setup({ sensitiveWindow: true, sensitiveUrls: ['secret\\.example'] }));

  // tab 101 navigates to a sensitive URL → window created around it, focused (share off)
  await fire(mock, 'onUpdated', 101, { url: 'https://secret.example/1' }, { id: 101, windowId: 1, url: 'https://secret.example/1' });
  assert.equal(mock.calls.windowsCreate.length, 1);
  assert.equal(mock.calls.windowsCreate[0].tabId, 101);
  assert.equal(mock.calls.windowsCreate[0].focused, true);
  let s = await getState(mock);
  const winId = s.sensitiveWindowId;
  assert.ok(winId != null);
  assert.equal(s.tabs.a.liveWindowId, winId);
  assert.ok(mock.calls.windowsUpdate.some(u => u.id === winId && u.props.focused === true));

  // a second one is moved, not given a new window
  await fire(mock, 'onUpdated', 103, { url: 'https://secret.example/2' }, { id: 103, windowId: 1, url: 'https://secret.example/2' });
  assert.equal(mock.calls.windowsCreate.length, 1);
  assert.deepEqual(mock.calls.tabsMove.at(-1), { ids: [103], windowId: winId, index: -1 });
  assert.equal(mock.openTabs.get(103).windowId, winId);

  // a tab already in the window is not moved again
  const moves = mock.calls.tabsMove.length;
  await fire(mock, 'onUpdated', 103, { url: 'https://secret.example/3' }, { id: 103, windowId: winId, url: 'https://secret.example/3' });
  assert.equal(mock.calls.tabsMove.length, moves);
});

test('routing is off by default: sensitive tabs stay where they are', async () => {
  const mock = await boot(setup({ sensitiveUrls: ['secret\\.example'] }));
  await fire(mock, 'onUpdated', 101, { url: 'https://secret.example/1' }, { id: 101, windowId: 1, url: 'https://secret.example/1' });
  assert.equal(mock.calls.windowsCreate.length, 0);
  assert.equal(mock.calls.tabsMove.length, 0);
});

test('assignTab into a sensitive project routes the tab', async () => {
  const mock = await boot(setup({ sensitiveWindow: true }));
  await send(mock, { type: 'setProjectSensitive', projectId: 'proj', sensitive: true });
  // setProjectSensitive swept project tab 103 into a new window
  const s0 = await getState(mock);
  const winId = s0.sensitiveWindowId;
  assert.ok(winId != null);
  assert.equal(mock.openTabs.get(103).windowId, winId);

  await send(mock, { type: 'assignTab', tabEntryId: 'a', toProjectId: 'proj' });
  assert.deepEqual(mock.calls.tabsMove.at(-1), { ids: [101], windowId: winId, index: -1 });
  const s = await getState(mock);
  assert.equal(s.tabs.a.sensitive, true);
  assert.equal(s.tabs.a.liveWindowId, winId);

  await send(mock, { type: 'assignTabs', tabEntryIds: ['s'], toProjectId: 'proj' });
  assert.deepEqual(mock.calls.tabsMove.at(-1).ids, [102]);
});

test('turning sensitiveWindow on sweeps existing sensitive tabs', async () => {
  const mock = await boot(setup({ sensitiveUrls: ['secret\\.example'] }));
  assert.equal(mock.calls.windowsCreate.length, 0);
  await send(mock, { type: 'updateSettings', settings: { sensitiveWindow: true } });
  assert.equal(mock.calls.windowsCreate.length, 1);
  assert.equal(mock.calls.windowsCreate[0].tabId, 102);
});

test('routing is not triggered by onAttached / onMoved (a user drag-out is respected)', async () => {
  const mock = await boot(setup({ sensitiveUrls: ['secret\\.example'] }));
  await send(mock, { type: 'updateSettings', settings: { sensitiveWindow: true } });
  const winId = (await getState(mock)).sensitiveWindowId;
  const creates = mock.calls.windowsCreate.length, moves = mock.calls.tabsMove.length;
  await fire(mock, 'onAttached', 102, { newWindowId: 1 });
  await fire(mock, 'onMoved', 102, { windowId: 1 });
  assert.equal(mock.calls.windowsCreate.length, creates);
  assert.equal(mock.calls.tabsMove.length, moves);
  assert.ok(winId != null);
});

test('windows.onRemoved clears sensitiveWindowId', async () => {
  const mock = await boot(setup({ sensitiveUrls: ['secret\\.example'] }));
  await send(mock, { type: 'updateSettings', settings: { sensitiveWindow: true } });
  const winId = (await getState(mock)).sensitiveWindowId;
  assert.ok(winId != null);
  await mock.closeWindow(winId);
  assert.equal((await getState(mock)).sensitiveWindowId, null);
});

// ── Normal tabs leave the sensitive window ────────────────────────────────

// Work windows 1 and 2, sensitive window 7 holding a sensitive tab, a sensitive-project tab,
// a normal tab `n` and a blank new tab `b`.
function outSetup(extra = {}) {
  const fixture = state({
    projects: [{ id: 'proj', name: 'Proj', sensitive: true }],
    settings: { sensitiveWindow: true, sensitiveUrls: ['secret\\.example'] },
    tabs: [
      entry({ id: 'w', url: 'https://w.example/', liveTabId: 11, liveWindowId: 1 }),
      entry({ id: 'w2', url: 'https://w2.example/', liveTabId: 12, liveWindowId: 2 }),
      entry({ id: 'sx', url: SECRET, liveTabId: 21, liveWindowId: 7, sensitive: true }),
      entry({ id: 'pp', url: 'https://p.example/', projectId: 'proj', liveTabId: 22, liveWindowId: 7, sensitive: true }),
      entry({ id: 'n', url: 'https://n.example/', liveTabId: 23, liveWindowId: 7 }),
      entry({ id: 'b', url: '', liveTabId: 24, liveWindowId: 7 }),
    ],
    sensitiveWindowId: 7,
    ...extra,
  });
  const liveTabs = [
    { id: 11, windowId: 1, url: 'https://w.example/' },
    { id: 12, windowId: 2, url: 'https://w2.example/' },
    { id: 21, windowId: 7, url: SECRET }, { id: 22, windowId: 7, url: 'https://p.example/' },
    { id: 23, windowId: 7, url: 'https://n.example/' },
    { id: 24, windowId: 7, url: 'chrome://newtab/', active: true },
  ];
  return { fixture, liveTabs };
}

test('a tab in the sensitive window that loads a normal page moves to the last-focused work window', async () => {
  const mock = await boot(outSetup());
  await fire(mock, 'onFocusChanged', 2);
  await fire(mock, 'onFocusChanged', 7);
  mock.openTabs.get(24).url = 'https://docs.example/';
  await fire(mock, 'onUpdated', 24, { url: 'https://docs.example/' }, { id: 24, windowId: 7, url: 'https://docs.example/', active: true });
  assert.deepEqual(mock.calls.tabsMove.at(-1), { ids: [24], windowId: 2, index: -1 });
  assert.equal((await getState(mock)).tabs.b.liveWindowId, 2);
  assert.ok(mock.calls.windowsUpdate.some(u => u.id === 2 && u.props.focused === true), 'user follows the tab');
});

test('blank new tabs and sensitive-project tabs stay in the sensitive window', async () => {
  const mock = await boot(outSetup());
  await fire(mock, 'onUpdated', 24, { url: 'chrome://newtab/' }, { id: 24, windowId: 7, url: 'chrome://newtab/' });
  // a sensitive-project tab stays sensitive whatever page it loads
  await fire(mock, 'onUpdated', 22, { url: 'https://other.example/' }, { id: 22, windowId: 7, url: 'https://other.example/' });
  assert.equal(mock.calls.tabsMove.length, 0);
  assert.equal(mock.calls.windowsCreate.length, 0);
});

test('with no other window, a normal tab gets a new window', async () => {
  const { fixture, liveTabs } = outSetup();
  fixture.tabs = Object.fromEntries(Object.entries(fixture.tabs).filter(([id]) => id !== 'w' && id !== 'w2'));
  const mock = await boot({ fixture, liveTabs: liveTabs.filter(t => t.windowId === 7) });
  await fire(mock, 'onUpdated', 23, { url: 'https://n.example/2' }, { id: 23, windowId: 7, url: 'https://n.example/2' });
  assert.equal(mock.calls.windowsCreate.length, 1);
  assert.equal(mock.calls.windowsCreate[0].tabId, 23);
  const s = await getState(mock);
  assert.equal(s.sensitiveWindowId, 7, 'the new window is not the sensitive one');
  assert.notEqual(s.tabs.n.liveWindowId, 7);
});

test('starting Share mode moves leftover normal tabs out before hiding, without focusing them', async () => {
  const mock = await boot(outSetup());
  await send(mock, { type: 'setShareMode', on: true });
  assert.equal(mock.openTabs.get(23).windowId, 1, 'normal tab left');
  assert.equal(mock.openTabs.get(21).windowId, 7, 'sensitive tab stayed');
  assert.equal(mock.openTabs.get(22).windowId, 7, 'project tab stayed');
  assert.equal(mock.openTabs.get(24).windowId, 7, 'blank tab stayed');
  assert.equal(mock.calls.windowsUpdate.some(u => u.id === 1 && u.props.focused === true), false);
});

// ── mergeWindows ───────────────────────────────────────────────────────────

test('mergeWindows never targets the sensitive window; sensitive tabs and curtain stay', async () => {
  const fixture = state({
    settings: { sensitiveUrls: ['secret\\.example'] },
    tabs: [
      entry({ id: 'n1', url: 'https://n1.example/', liveTabId: 11, liveWindowId: 1 }),
      entry({ id: 'sx', url: SECRET, liveTabId: 21, liveWindowId: 7, sensitive: true }),
      entry({ id: 'sy', url: SECRET + '2', liveTabId: 22, liveWindowId: 7, sensitive: true }),
      entry({ id: 'nz', url: 'https://nz.example/', liveTabId: 23, liveWindowId: 7 }),
    ],
  });
  fixture.sensitiveWindowId = 7;
  const liveTabs = [
    { id: 11, windowId: 1, url: 'https://n1.example/' },
    // sensitive window is the biggest, so it would win "most tabs" if not excluded
    { id: 21, windowId: 7, url: SECRET }, { id: 22, windowId: 7, url: SECRET + '2' },
    { id: 23, windowId: 7, url: 'https://nz.example/' },
    { id: 24, windowId: 7, url: 'chrome-extension://test-id/share/curtain.html' }, // curtain / untracked
  ];
  const mock = await boot({ fixture, liveTabs });
  const r = await send(mock, { type: 'mergeWindows' });
  assert.equal(r.windowId, 1, 'target is the normal window');
  assert.equal(r.merged, 1);
  assert.deepEqual(mock.calls.tabsMove.map(m => m.ids), [[23]]);
  assert.equal(mock.openTabs.get(21).windowId, 7);
  assert.equal(mock.openTabs.get(22).windowId, 7);
  assert.equal(mock.openTabs.get(24).windowId, 7);
  assert.equal(mock.openTabs.get(23).windowId, 1);
  assert.equal((await getState(mock)).tabs.nz.liveWindowId, 1);
});

// ── keep-vs-discard ────────────────────────────────────────────────────────

test('a routed Inbox tab closed later still follows keep-vs-discard rules', async () => {
  const run = async (urlStats) => {
    const { fixture, liveTabs } = setup({ sensitiveUrls: ['secret\\.example'] }, { urlStats });
    const mock = await boot({ fixture, liveTabs });
    await send(mock, { type: 'updateSettings', settings: { sensitiveWindow: true } }); // routes tab 102
    assert.equal(mock.calls.windowsCreate.length, 1);
    assert.equal(mock.calls.tabsRemove.length, 0, 'a move must not close anything');
    assert.ok((await getState(mock)).tabs.s, 'entry survives the move');
    mock.openTabs.delete(102);
    await fire(mock, 'onRemoved', 102);
    return (await getState(mock)).tabs.s;
  };
  // transient (frequency below threshold) -> discarded on close
  assert.equal(await run({}), undefined);
  // frequently opened -> kept on close
  const kept = await run({ [SECRET]: { count: 5, lastOpenedAt: 1 } });
  assert.equal(kept.kept, true);
  assert.equal(kept.liveTabId, null);
});
