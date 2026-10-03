// rank.js — pure, DOM-free ranking logic for Spotlight.
//
// Loaded two ways, with no build step:
//   • As a classic <script> in spotlight.html (runs before spotlight.js) — it
//     assigns globalThis.TabosaurusRank, which spotlight.js then calls.
//   • Imported from Node in tests/bench — the import executes this file and the
//     same global assignment applies, so tests read globalThis.TabosaurusRank.
//
// It therefore uses NO `export` keyword (which would be invalid in a classic
// script) and NO DOM or chrome.* access. All state comes in as arguments, so it
// can be benchmarked and unit-tested headlessly.
//
// Behavior here must stay identical to the inline logic it replaced in
// spotlight.js; tests/spotlight-rank.test.js guards that.

(function (root) {
  function projectName(state, pid) {
    return (state && state.projects && state.projects[pid] && state.projects[pid].name) || '';
  }

  // Sort comparator: open ("live") tabs first, then most-recently-active
  // (lastActiveAt, falling back to addedAt) descending.
  function byLiveThenRecent(a, b) {
    const aLive = a.liveTabId !== null ? 1 : 0;
    const bLive = b.liveTabId !== null ? 1 : 0;
    if (bLive !== aLive) return bLive - aLive;
    return (b.lastActiveAt ?? b.addedAt) - (a.lastActiveAt ?? a.addedAt);
  }

  function getPinnedTabs(state) {
    if (!state || !state.tabs) return [];
    return Object.values(state.tabs).filter(t => t.pinned).sort(byLiveThenRecent);
  }

  // The per-keystroke hot path. Returns the tab entries to show for `rawQuery`.
  function getTabResults(state, rawQuery) {
    if (!state || !state.tabs) return [];
    const tabs = Object.values(state.tabs);
    const q = String(rawQuery || '').trim().toLowerCase();
    const pinnedIds = new Set(getPinnedTabs(state).map(t => t.id));
    const nonPinned = tabs.filter(t => !pinnedIds.has(t.id));

    if (!q) {
      const limit = (state.settings && state.settings.spotlightResultLimit) ?? 10;
      return nonPinned.sort(byLiveThenRecent).slice(0, limit);
    }

    const scored = [];
    for (const tab of nonPinned) {
      const hay = `${tab.title} ${tab.url} ${projectName(state, tab.projectId)}`.toLowerCase();
      if (hay.includes(q)) {
        const ti = tab.title.toLowerCase().indexOf(q);
        scored.push({ tab, score: ti >= 0 ? ti : 1000 });
      }
    }
    scored.sort((a, b) => {
      const aLive = a.tab.liveTabId !== null ? 1 : 0;
      const bLive = b.tab.liveTabId !== null ? 1 : 0;
      if (bLive !== aLive) return bLive - aLive;
      return a.score - b.score;
    });
    return scored.slice(0, 12).map(s => s.tab);
  }

  root.TabosaurusRank = { projectName, byLiveThenRecent, getPinnedTabs, getTabResults };
})(globalThis);
