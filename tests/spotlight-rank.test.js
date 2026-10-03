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
