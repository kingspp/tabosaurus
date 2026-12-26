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
// Originally extracted verbatim from spotlight.js's inline logic; since then
// it has grown per-word (AND) matching and the current-project rank boost
// below. tests/spotlight-rank.test.js guards all of this behavior.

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

  // Hidden from every Spotlight list: tabs matching a spotlightHideUrls rule, and
  // (in Share mode) sensitive tabs.
  const hiddenWhileSharing = (state, t) => !!t.spotlightHidden || !!(state.shareMode && state.shareMode.on && t.sensitive);

  function getPinnedTabs(state) {
    if (!state || !state.tabs) return [];
    return Object.values(state.tabs).filter(t => t.pinned && !hiddenWhileSharing(state, t)).sort(byLiveThenRecent);
  }

  // The per-keystroke hot path. Returns the tab entries to show for `rawQuery`.
  //
  // `currentProjectId` (optional) is the project of the tab the overlay was
  // opened from (or the active project, as a fallback). When
  // settings.spotlightProjectBoost is on (default) and it's given, tabs in
  // that project are boosted to their own top rank tier — this is a BOOST,
  // not a filter, so other projects' matches still show up below it.
  //
  // Judgment call on tier order: current-project tier is checked before the
  // live/closed split, i.e. a *closed* tab in the current project ranks
  // above a *live* tab in another project. The feature is "show me my
  // current project first", so project membership should win before
  // liveness; reversing that would bury the current-project tabs the user
  // asked to see first.
  function getTabResults(state, rawQuery, currentProjectId, currentTabEntryId) {
    if (!state || !state.tabs) return [];
    const tabs = Object.values(state.tabs).filter(t => !hiddenWhileSharing(state, t));
    const q = String(rawQuery || '').trim().toLowerCase();
    const pinnedIds = new Set(getPinnedTabs(state).map(t => t.id));
    const nonPinned = tabs.filter(t => !pinnedIds.has(t.id));

    const boostOn = ((state.settings && state.settings.spotlightProjectBoost) ?? true) 
      && !!currentProjectId && currentProjectId !== 'inbox'; // Inbox is scratch, not a context
    const projTier = tab => (boostOn && tab.projectId === currentProjectId) ? 1 : 0;

    if (!q) {
      // Empty query = "recent tabs": the tab you're already on is no use there.
      const candidates = nonPinned.filter(t => t.id !== currentTabEntryId);
      const limit = (state.settings && state.settings.spotlightResultLimit) ?? 10;
      return candidates.sort((a, b) => {
        const pDiff = projTier(b) - projTier(a);
        return pDiff !== 0 ? pDiff : byLiveThenRecent(a, b);
      }).slice(0, limit);
    }

    // Tokens are ANDed: a tab only matches if every whitespace-separated
    // token appears somewhere in the haystack. Score is the index of the
    // FIRST token within the title (lower = earlier = better), or 1000 if
    // that token isn't in the title (i.e. it only matched via url/project
    // name) — same rule as before, just applied to tokens[0] instead of the
    // whole query, so single-word queries are unaffected.
    const tokens = q.split(/\s+/).filter(Boolean);
    const scored = [];
    for (const tab of nonPinned) {
      const hay = `${tab.title} ${tab.url} ${projectName(state, tab.projectId)}`.toLowerCase();
      if (tokens.every(tok => hay.includes(tok))) {
        const ti = tab.title.toLowerCase().indexOf(tokens[0]);
        scored.push({ tab, score: ti >= 0 ? ti : 1000 });
      }
    }
    scored.sort((a, b) => {
      const pDiff = projTier(b.tab) - projTier(a.tab);
      if (pDiff !== 0) return pDiff;
      const aLive = a.tab.liveTabId !== null ? 1 : 0;
      const bLive = b.tab.liveTabId !== null ? 1 : 0;
      if (bLive !== aLive) return bLive - aLive;
      return a.score - b.score;
    });
    return scored.slice(0, 12).map(s => s.tab);
  }

  root.TabosaurusRank = { projectName, byLiveThenRecent, getPinnedTabs, getTabResults };
})(globalThis);
