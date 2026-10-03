// bench-state.js — synthetic large-state generators for performance benchmarking.
//
// Reuses the same entry/state builders the functional tests use, so the shapes
// stay in lockstep with createTabEntry() in background.js. Zero dependencies.
//
// genState({ tabs, projects, liveFraction, dupFraction }) returns:
//   { fixture, liveTabs }
// matching what boot() in ../chrome-mock.js expects.

import { entry, state, resetSeq } from '../fixtures.js';

// A pool of realistic-ish hostnames so duplicate detection and URL stats get a
// realistic key distribution instead of one giant bucket.
const HOSTS = [
  'github.com', 'docs.google.com', 'stackoverflow.com', 'youtube.com',
  'mail.google.com', 'notion.so', 'figma.com', 'jira.atlassian.net',
  'news.ycombinator.com', 'reddit.com', 'twitter.com', 'localhost:3000',
];

/**
 * Build a large but well-formed tabosaurusState plus the matching list of
 * "currently open" tabs for the Chrome mock.
 *
 * @param {object}  opts
 * @param {number}  opts.tabs          total tab entries to generate
 * @param {number}  opts.projects      number of non-Inbox projects to spread across
 * @param {number}  opts.liveFraction  fraction (0..1) of entries that are open tabs
 * @param {number}  opts.dupFraction   fraction (0..1) of entries that collide on URL
 * @param {number}  opts.seed          deterministic RNG seed
 */
export function genState({
  tabs = 1000,
  projects = 12,
  liveFraction = 0.4,
  dupFraction = 0.25,
  seed = 1,
} = {}) {
  resetSeq();
  const rand = mulberry32(seed);

  const projectDefs = Array.from({ length: projects }, (_, i) => ({
    id: `p${i}`,
    name: `Project ${i}`,
    color: '#4aa3e8',
  }));
  const projectIds = ['inbox', ...projectDefs.map(p => p.id)];

  // A bounded pool of URLs; dupFraction of tabs reuse an existing URL so that
  // getDuplicateCount/mergeDuplicates have real collisions to chew through.
  const uniqueUrlCount = Math.max(1, Math.round(tabs * (1 - dupFraction)));
  const urlPool = Array.from({ length: uniqueUrlCount }, (_, i) => {
    const host = HOSTS[i % HOSTS.length];
    return `https://${host}/path/${i}`;
  });

  let nextLiveTabId = 9000;
  let nextWindowId = 1;
  const entries = [];
  const liveTabs = [];

  for (let i = 0; i < tabs; i++) {
    const url = urlPool[Math.floor(rand() * urlPool.length)];
    const projectId = projectIds[Math.floor(rand() * projectIds.length)];
    const isLive = rand() < liveFraction;

    const over = {
      id: `t${i}`,
      projectId,
      url,
      title: `Tab ${i} — ${url}`,
      addedAt: 1_000_000 + i,
      lastActiveAt: 1_000_000 + Math.floor(rand() * tabs),
      order: i,
    };

    if (isLive) {
      const liveTabId = nextLiveTabId++;
      const liveWindowId = (nextWindowId = 1 + (i % 8)); // spread across 8 windows
      over.liveTabId = liveTabId;
      over.liveWindowId = liveWindowId;
      liveTabs.push({ id: liveTabId, windowId: liveWindowId, url, title: over.title });
    }

    entries.push(entry(over));
  }

  // Give urlStats some bulk too — recordOpen writes here in real use.
  const urlStats = {};
  for (const u of urlPool.slice(0, Math.min(urlPool.length, 400))) {
    urlStats[u] = { count: 1 + Math.floor(rand() * 5), lastOpen: 1_000_000 };
  }

  const fixture = state({
    tabs: entries,
    projects: projectDefs,
    urlStats,
  });

  return { fixture, liveTabs };
}

/** Tiny deterministic PRNG so runs are reproducible. */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Approximate persisted-storage footprint in bytes (what chrome.storage holds). */
export function storageBytes(fixture) {
  return Buffer.byteLength(JSON.stringify(fixture), 'utf8');
}
