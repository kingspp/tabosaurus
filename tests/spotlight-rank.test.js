// spotlight-rank.test.js — guards the pure Spotlight ranking extracted into
// spotlight/rank.js. These assert the exact behavior that used to live inline
// in spotlight.js (pinned ordering, empty-query default list, scored search).
// Importing rank.js runs its IIFE and populates globalThis.TabosaurusRank.

import test from 'node:test';
import assert from 'node:assert/strict';
import { entry, state } from './fixtures.js';

await import('../spotlight/rank.js');
const Rank = globalThis.TabosaurusRank;

function makeState(over = {}) {
  return state({
    projects: [{ id: 'work', name: 'Work Project' }],
    ...over,
  });
}

test('getPinnedTabs returns only pinned, live-first then most-recent', () => {
  const s = makeState({
    tabs: [
      entry({ id: 'a', pinned: true,  liveTabId: null, lastActiveAt: 100 }),
      entry({ id: 'b', pinned: true,  liveTabId: 5,    lastActiveAt: 50  }),
      entry({ id: 'c', pinned: true,  liveTabId: 6,    lastActiveAt: 90  }),
      entry({ id: 'd', pinned: false, liveTabId: 7,    lastActiveAt: 999 }),
    ],
  });
  const ids = Rank.getPinnedTabs(s).map(t => t.id);
  // live (c@90, b@50) before saved (a), and within live more-recent first.
  assert.deepEqual(ids, ['c', 'b', 'a']);
});

test('empty query: non-pinned, live-first/recent, capped at spotlightResultLimit', () => {
  const tabs = [];
  for (let i = 0; i < 15; i++) tabs.push(entry({ id: `t${i}`, liveTabId: null, lastActiveAt: i }));
  tabs.push(entry({ id: 'pinned', pinned: true, liveTabId: 8 }));
  const s = makeState({ tabs, settings: { spotlightResultLimit: 5 } });

  const res = Rank.getTabResults(s, '');
  assert.equal(res.length, 5, 'respects spotlightResultLimit');
  assert.ok(!res.some(t => t.id === 'pinned'), 'excludes pinned tabs');
  // Most-recent first → highest lastActiveAt (t14, t13, …).
  assert.deepEqual(res.map(t => t.id), ['t14', 't13', 't12', 't11', 't10']);
});

test('empty query: limit defaults to 10 when settings absent', () => {
  const tabs = [];
  for (let i = 0; i < 20; i++) tabs.push(entry({ id: `t${i}`, liveTabId: null, lastActiveAt: i }));
  const s = makeState({ tabs }); // state() leaves settings undefined
  assert.equal(Rank.getTabResults(s, '').length, 10);
});

test('scored query: substring match across title+url+project, title-position ordering', () => {
  const s = makeState({
    tabs: [
      entry({ id: 'm1', title: 'zzz alpha',  url: 'https://x/',        projectId: 'inbox' }),
      entry({ id: 'm2', title: 'alpha lead', url: 'https://y/',        projectId: 'inbox' }),
      entry({ id: 'm3', title: 'no hit',     url: 'https://alpha.io/', projectId: 'inbox' }), // url match only → score 1000
      entry({ id: 'm4', title: 'no hit2',    url: 'https://q/',        projectId: 'work'  }), // matches via project name "Work Project"? no — query is 'alpha'
      entry({ id: 'no', title: 'nothing',    url: 'https://z/',        projectId: 'inbox' }),
    ],
  });
  const ids = Rank.getTabResults(s, 'alpha').map(t => t.id);
  // All saved (liveTabId null), so live-first is a no-op here:
  // m2 (title idx 0) < m1 (title idx 4) < m3 (url-only, score 1000). 'no' excluded.
  assert.deepEqual(ids, ['m2', 'm1', 'm3']);
});

test('scored query: open tabs rank before saved tabs regardless of title-match score', () => {
  const s = makeState({
    tabs: [
      entry({ id: 'saved-best',  title: 'alpha lead', url: 'https://y/', liveTabId: null }), // best score, saved
      entry({ id: 'open-worst',  title: 'zzz alpha',  url: 'https://x/', liveTabId: 5    }), // worse score, open
      entry({ id: 'open-urlonly', title: 'no hit',    url: 'https://alpha.io/', liveTabId: 6 }), // score 1000, open
    ],
  });
  const ids = Rank.getTabResults(s, 'alpha').map(t => t.id);
  // Open tabs first (sorted by score among themselves), then saved.
  assert.deepEqual(ids, ['open-worst', 'open-urlonly', 'saved-best']);
});

test('scored query: matches on project name via the haystack', () => {
  const s = makeState({
    tabs: [entry({ id: 'w', title: 'untitled', url: 'https://u/', projectId: 'work' })],
  });
  const ids = Rank.getTabResults(s, 'work project').map(t => t.id);
  assert.deepEqual(ids, ['w']);
});

test('scored query caps results at 12', () => {
  const tabs = [];
  for (let i = 0; i < 30; i++) tabs.push(entry({ id: `t${i}`, title: `match ${i}`, url: 'https://m/' }));
  const s = makeState({ tabs });
  assert.equal(Rank.getTabResults(s, 'match').length, 12);
});

test('guards empty/missing state', () => {
  assert.deepEqual(Rank.getTabResults(null, 'x'), []);
  assert.deepEqual(Rank.getPinnedTabs({}), []);
});

// ─── Per-word (AND) matching ────────────────────────────────────────────────

test('multi-word query: every token must appear (AND), across title+url+project', () => {
  const s = makeState({
    projects: [{ id: 'kafka', name: 'Kafka migration' }],
    tabs: [
      entry({ id: 'hit',  title: 'MLEN-12 Jira', url: 'https://jira/', projectId: 'kafka' }),
      entry({ id: 'miss', title: 'MLEN-12 Jira', url: 'https://jira/', projectId: 'inbox' }), // no "kafka" anywhere
    ],
  });
  const ids = Rank.getTabResults(s, 'kafka jira').map(t => t.id);
  assert.deepEqual(ids, ['hit']);
});

test('multi-word query: order of tokens in the query does not matter', () => {
  const s = makeState({
    projects: [{ id: 'kafka', name: 'Kafka migration' }],
    tabs: [entry({ id: 'hit', title: 'MLEN-12 Jira', url: 'https://jira/', projectId: 'kafka' })],
  });
  assert.deepEqual(Rank.getTabResults(s, 'jira kafka').map(t => t.id), ['hit']);
});

test('single-word query behaves exactly as before (unchanged scoring)', () => {
  const s = makeState({
    tabs: [
      entry({ id: 'm1', title: 'zzz alpha',  url: 'https://x/' }),
      entry({ id: 'm2', title: 'alpha lead', url: 'https://y/' }),
    ],
  });
  assert.deepEqual(Rank.getTabResults(s, 'alpha').map(t => t.id), ['m2', 'm1']);
});

// ─── Current-project boost ──────────────────────────────────────────────────

test('empty query: current-project tabs rank above others, boost on', () => {
  const s = makeState({
    projects: [{ id: 'work', name: 'Work' }],
    settings: { spotlightProjectBoost: true },
    tabs: [
      entry({ id: 'other-recent', projectId: 'inbox', liveTabId: null, lastActiveAt: 200 }),
      entry({ id: 'cur-older',    projectId: 'work',  liveTabId: null, lastActiveAt: 50  }),
    ],
  });
  const ids = Rank.getTabResults(s, '', 'work').map(t => t.id);
  assert.deepEqual(ids, ['cur-older', 'other-recent']);
});

test('search results: current-project tier beats live tabs in other projects', () => {
  const s = makeState({
    projects: [{ id: 'work', name: 'Work' }],
    tabs: [
      entry({ id: 'cur-closed',  title: 'alpha doc', url: 'https://a/', projectId: 'work',  liveTabId: null }),
      entry({ id: 'other-live',  title: 'alpha doc', url: 'https://b/', projectId: 'inbox', liveTabId: 5    }),
    ],
  });
  const ids = Rank.getTabResults(s, 'alpha', 'work').map(t => t.id);
  assert.deepEqual(ids, ['cur-closed', 'other-live']);
});

test('boost is a rank, not a filter: other-project matches still appear', () => {
  const s = makeState({
    projects: [{ id: 'work', name: 'Work' }],
    tabs: [
      entry({ id: 'cur',   title: 'alpha doc', url: 'https://a/', projectId: 'work'  }),
      entry({ id: 'other', title: 'alpha doc', url: 'https://b/', projectId: 'inbox' }),
    ],
  });
  const ids = Rank.getTabResults(s, 'alpha', 'work').map(t => t.id);
  assert.equal(ids.length, 2);
  assert.ok(ids.includes('other'));
});

test('boost off via setting: no project tiering', () => {
  const s = makeState({
    projects: [{ id: 'work', name: 'Work' }],
    settings: { spotlightProjectBoost: false },
    tabs: [
      entry({ id: 'other-recent', projectId: 'inbox', liveTabId: null, lastActiveAt: 200 }),
      entry({ id: 'cur-older',    projectId: 'work',  liveTabId: null, lastActiveAt: 50  }),
    ],
  });
  const ids = Rank.getTabResults(s, '', 'work').map(t => t.id);
  assert.deepEqual(ids, ['other-recent', 'cur-older']);
});

test('no currentProjectId passed: identical to no boost', () => {
  const s = makeState({
    projects: [{ id: 'work', name: 'Work' }],
    tabs: [
      entry({ id: 'other-recent', projectId: 'inbox', liveTabId: null, lastActiveAt: 200 }),
      entry({ id: 'cur-older',    projectId: 'work',  liveTabId: null, lastActiveAt: 50  }),
    ],
  });
  const ids = Rank.getTabResults(s, '').map(t => t.id);
  assert.deepEqual(ids, ['other-recent', 'cur-older']);
});

test('no boost when the current project is Inbox (scratch, not a working context)', () => {
  const s = makeState({
    projects: [{ id: 'work', name: 'Work' }],
    tabs: [
      entry({ id: 'work-recent', projectId: 'work',  liveTabId: null, lastActiveAt: 200 }),
      entry({ id: 'inbox-older', projectId: 'inbox', liveTabId: null, lastActiveAt: 50  }),
    ],
  });
  const ids = Rank.getTabResults(s, '', 'inbox').map(t => t.id);
  assert.deepEqual(ids, ['work-recent', 'inbox-older']);
});

test('empty query excludes the current tab; a search still finds it', () => {
  const s = makeState({ tabs: [
    entry({ id: 'cur', title: 'Current', liveTabId: 1, lastActiveAt: 9 }),
    entry({ id: 'other', title: 'Other', liveTabId: 2, lastActiveAt: 1 }),
  ] });
  assert.deepEqual(Rank.getTabResults(s, '', null, 'cur').map(t => t.id), ['other']);
  assert.deepEqual(Rank.getTabResults(s, 'current', null, 'cur').map(t => t.id), ['cur']);
});

test('share mode on: sensitive tabs are hidden from pinned, recent and search', () => {
  const tabs = [
    entry({ id: 'sec', title: 'Secret bank', sensitive: true, pinned: true,  liveTabId: 1 }),
    entry({ id: 'sec2', title: 'Secret mail', sensitive: true, liveTabId: 2 }),
    entry({ id: 'ok', title: 'Secret recipes', liveTabId: 3 }),
  ];
  const s = makeState({ tabs });
  s.shareMode = { on: true };
  assert.deepEqual(Rank.getPinnedTabs(s).map(t => t.id), []);
  assert.deepEqual(Rank.getTabResults(s, '').map(t => t.id), ['ok']);
  assert.deepEqual(Rank.getTabResults(s, 'secret').map(t => t.id), ['ok']);
});

test('share mode off or absent: sensitive tabs still shown', () => {
  const tabs = [
    entry({ id: 'sec', title: 'Secret bank', sensitive: true, pinned: true, liveTabId: 1 }),
    entry({ id: 'sec2', title: 'Secret mail', sensitive: true, liveTabId: 2 }),
  ];
  for (const sm of [undefined, { on: false }]) {
    const s = makeState({ tabs });
    if (sm) s.shareMode = sm;
    assert.deepEqual(Rank.getPinnedTabs(s).map(t => t.id), ['sec']);
    assert.deepEqual(Rank.getTabResults(s, 'secret').map(t => t.id), ['sec2']);
  }
});

test('spotlightHidden tabs are hidden from pinned, recent and search, share mode or not', () => {
  const s = makeState({ tabs: [
    entry({ id: 'h', title: 'Hidden bank', spotlightHidden: true, pinned: true, liveTabId: 1 }),
    entry({ id: 'h2', title: 'Hidden mail', spotlightHidden: true, liveTabId: 2 }),
    entry({ id: 'ok', title: 'Hidden recipes', liveTabId: 3 }),
  ] });
  assert.deepEqual(Rank.getPinnedTabs(s).map(t => t.id), []);
  assert.deepEqual(Rank.getTabResults(s, '').map(t => t.id), ['ok']);
  assert.deepEqual(Rank.getTabResults(s, 'hidden').map(t => t.id), ['ok']);
});
