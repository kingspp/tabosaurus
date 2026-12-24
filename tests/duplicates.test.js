// duplicates.test.js — getDuplicateCount + mergeDuplicates.
//
// Dedupe rules (from background.js):
//  - Group entries by exact url.
//  - Among LIVE (open) dupes: keep the most recently active, close the rest.
//  - Among SAVED dupes: if any live entry keeps the url, drop ALL saved dupes;
//    otherwise keep the most recently active saved entry, drop the rest.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

function dupFixture() {
  return state({
    tabs: [
      // U1: two live + one saved → keep live B, close A, drop saved C.
      entry({ id: 'A', url: 'https://u1', liveTabId: 100, liveWindowId: 1, lastActiveAt: 5 }),
      entry({ id: 'B', url: 'https://u1', liveTabId: 101, liveWindowId: 1, lastActiveAt: 9 }),
      entry({ id: 'C', url: 'https://u1', liveTabId: null, lastActiveAt: 7 }),
      // U2: two saved, no live → keep most recent (E), drop D.
      entry({ id: 'D', url: 'https://u2', liveTabId: null, lastActiveAt: 2 }),
      entry({ id: 'E', url: 'https://u2', liveTabId: null, lastActiveAt: 8 }),
      // U3: unique live → untouched.
      entry({ id: 'F', url: 'https://u3', liveTabId: 102, liveWindowId: 1, lastActiveAt: 1 }),
    ],
  });
}

test('getDuplicateCount reports the right number of removable tabs', async () => {
  const mock = await boot({ fixture: dupFixture() });
  const r = await send(mock, { type: 'getDuplicateCount' });
  assert.equal(r.dupUrls, 2);
  assert.equal(r.extraTabs, 3);
});

test('mergeDuplicates closes live dupes, drops saved dupes, keeps survivors', async () => {
  const mock = await boot({ fixture: dupFixture() });
  const r = await send(mock, { type: 'mergeDuplicates' });
  assert.equal(r.merged, 3);

  const s = await getState(mock);
  const ids = Object.keys(s.tabs).sort();
  // Survivors: B (live keeper of u1), F (unique), and the most-recent saved u2 (E).
  assert.deepEqual(ids, ['B', 'E', 'F']);

  // The stale live dupe (tab 100 = entry A) was actually closed in Chrome.
  const removed = mock.calls.tabsRemove.flat();
  assert.ok(removed.includes(100), 'closed the older live duplicate');
  assert.ok(!removed.includes(101), 'kept the newer live duplicate open');

  assert.equal(s.stats.totalMerged, 3);
});

test('getDuplicateCount and mergeDuplicates agree on the count', async () => {
  const mock = await boot({ fixture: dupFixture() });
  const count = await send(mock, { type: 'getDuplicateCount' });
  const merge = await send(mock, { type: 'mergeDuplicates' });
  assert.equal(count.extraTabs, merge.merged);
});

test('getDuplicateCount/mergeDuplicates match on normalized URL, not exact string (hash/trailing-slash variants)', async () => {
  const mock = await boot({
    fixture: state({
      tabs: [
        // Same Google Doc, different scroll-position hash — same page to a user.
        entry({ id: 'A', url: 'https://docs.google.com/document/d/1', liveTabId: null, lastActiveAt: 5 }),
        entry({ id: 'B', url: 'https://docs.google.com/document/d/1#heading=h.xyz', liveTabId: null, lastActiveAt: 9 }),
      ],
    }),
  });
  const count = await send(mock, { type: 'getDuplicateCount' });
  assert.equal(count.dupUrls, 1);
  assert.equal(count.extraTabs, 1);

  const merge = await send(mock, { type: 'mergeDuplicates' });
  assert.equal(merge.merged, 1);
  const s = await getState(mock);
  assert.deepEqual(Object.keys(s.tabs), ['B'], 'keeps the most recently active of the normalized-URL duplicates');
});

test('syncLiveTabs (e.g. on extension reload) absorbs a saved duplicate into the matching live entry', async () => {
  const mock = await boot({
    fixture: state({
      tabs: [
        entry({ id: 'live',  url: 'https://lucid.app/documents', liveTabId: 9000, liveWindowId: 1 }),
        entry({ id: 'saved', url: 'https://lucid.app/documents', liveTabId: null }),
      ],
    }),
    liveTabs: [{ id: 9000, url: 'https://lucid.app/documents', title: 'Documents' }],
  });

  // syncLiveTabs runs on onInstalled (fired when the extension is reloaded).
  await mock.listeners.onInstalled[0]({ reason: 'update' });

  const s = await getState(mock);
  assert.deepEqual(Object.keys(s.tabs), ['live'], 'saved duplicate is folded into the live entry');
  assert.equal(s.tabs.live.liveTabId, 9000);
  assert.deepEqual(mock.calls.tabsRemove, [], 'the open tab itself is never touched');
});

test('mergeCloseUrls patterns are closed on merge (live closed, saved dropped, bad regex ignored)', async () => {
  const mock = await boot({ fixture: state({ tabs: [
    entry({ id: 'X', url: 'https://ads.example.com/a', liveTabId: 200, liveWindowId: 1 }),
    entry({ id: 'Y', url: 'https://ads.example.com/b', liveTabId: null }),
    entry({ id: 'Z', url: 'https://keep.com', liveTabId: 201, liveWindowId: 1 }),
  ] }) });
  await send(mock, { type: 'updateSettings', settings: { mergeCloseUrls: ['^https://ads\\.', '(' , ' '] } });
  assert.deepEqual((await getState(mock)).settings.mergeCloseUrls, [{ type: 'regex', value: '^https://ads\\.', enabled: true }]);
  const dc = await send(mock, { type: 'getDuplicateCount' });
  assert.equal(dc.extraTabs, 2);
  assert.deepEqual(dc.closeIds.sort(), ['X', 'Y'], 'closeIds names exactly the entries merge removes (drives the Spotlight highlight)');
  const r = await send(mock, { type: 'mergeDuplicates' });
  assert.equal(r.merged, 2);
  assert.deepEqual(Object.keys((await getState(mock)).tabs), ['Z']);
  assert.deepEqual(mock.calls.tabsRemove.flat(), [200]);
});

// The mock's query({active}) returns the first live tab — that's "the tab the user is looking at".
test('mergeCloseUrls also closes matching untracked tabs (e.g. blank New Tab), incl. other windows\' active ones', async () => {
  const mock = await boot({
    fixture: state({ tabs: [entry({ id: 'Z', url: 'https://keep.com', liveTabId: 201, liveWindowId: 1 })] }),
    liveTabs: [
      { id: 201, url: 'https://keep.com', active: true },
      { id: 300, url: 'chrome://newtab/' },
      { id: 301, url: '', pendingUrl: 'chrome://newtab/' },
      { id: 302, windowId: 2, url: 'chrome://newtab/', active: true },
      { id: 303, url: 'chrome://settings/' },
    ],
  });
  await send(mock, { type: 'updateSettings', settings: { mergeCloseUrls: ['^chrome://newtab'] } });
  assert.equal((await send(mock, { type: 'getDuplicateCount' })).extraTabs, 3);
  const r = await send(mock, { type: 'mergeDuplicates' });
  assert.equal(r.merged, 3);
  assert.deepEqual(mock.calls.tabsRemove.flat().sort(), [300, 301, 302]);
  assert.deepEqual(Object.keys((await getState(mock)).tabs), ['Z']);
});

test('mergeCloseUrls never closes the tab the user is looking at', async () => {
  const mock = await boot({ liveTabs: [{ id: 400, url: 'chrome://newtab/', active: true }, { id: 401, url: 'chrome://newtab/' }] });
  await send(mock, { type: 'updateSettings', settings: { mergeCloseUrls: ['^chrome://newtab'] } });
  await send(mock, { type: 'mergeDuplicates' });
  assert.deepEqual(mock.calls.tabsRemove.flat(), [401]);
});

test('rule types, disabled rules, and legacy string migration all drive the matcher', async () => {
  const mock = await boot({ fixture: state({ tabs: [
    entry({ id: 'a', url: 'https://sub.zoom.us/j/1', liveTabId: 210, liveWindowId: 1 }),
    entry({ id: 'b', url: 'https://notzoom.us/', liveTabId: 211, liveWindowId: 1 }),
    entry({ id: 'c', url: 'https://x.com/oauth/callback?c=1', liveTabId: 212, liveWindowId: 1 }),
    entry({ id: 'd', url: 'https://off.com/', liveTabId: 213, liveWindowId: 1 }),
    entry({ id: 'e', url: 'https://keep.com/', liveTabId: 214, liveWindowId: 1 }),
  ] }) });
  await send(mock, { type: 'updateSettings', settings: { mergeCloseUrls: [
    { type: 'domain', value: 'Zoom.us' },                        // subdomains yes, notzoom.us no
    { type: 'contains', value: '/oauth/callback' },
    { type: 'startswith', value: 'https://off.com', enabled: false },
    'legacy-string-(',                                           // bad regex dropped
    'keep\\.com',                                                // legacy string = regex rule
  ] } });
  const r = await send(mock, { type: 'countRuleMatches', key: 'mergeCloseUrls' });
  assert.deepEqual(r.rules.map(x => x.count), [1, 1, 1, 1]);
  assert.equal(r.total, 3, 'disabled rule is previewed but not counted in the total');
  assert.equal(r.rules[0].titles.length, 1);
  assert.equal((await send(mock, { type: 'mergeDuplicates' })).merged, 3);
  assert.deepEqual(Object.keys((await getState(mock)).tabs).sort(), ['b', 'd']);
});

test('countRuleMatches previews a draft without saving it; flags uncompilable rules with 0', async () => {
  const mock = await boot({ fixture: state({ tabs: [entry({ id: 'a', url: 'https://a.com/x', liveTabId: 220, liveWindowId: 1 })] }) });
  const r = await send(mock, { type: 'countRuleMatches', key: 'sensitiveUrls', rules: [
    { type: 'domain', value: 'a.com', enabled: true }, { type: 'regex', value: '(', enabled: true },
  ] });
  assert.deepEqual(r.rules.map(x => x.count), [1, 0]);
  assert.deepEqual((await getState(mock)).settings.sensitiveUrls, []);
});
