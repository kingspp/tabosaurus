// background.js — Tabosaurus Service Worker (Manifest V3)
'use strict';

// ─── Constants ────────────────────────────────────────────────────────────────

const PROJECT_COLORS = [
  '#e0a13a','#4aa3e8','#e0556f','#3ac08a',
  '#9a6ff5','#7c83ff','#ec7d90','#5ed0a4',
  '#c4a0f5','#6fb6ee','#f4a36a','#60c8b8',
];

const TAB_PALETTE = [
  { cb: 'rgba(224,85,111,0.18)',   cf: '#ec7d90' },
  { cb: 'rgba(224,145,58,0.18)',   cf: '#e6a85e' },
  { cb: 'rgba(74,163,232,0.18)',   cf: '#6fb6ee' },
  { cb: 'rgba(58,192,138,0.18)',   cf: '#5ed0a4' },
  { cb: 'rgba(154,111,245,0.18)',  cf: '#b094f8' },
  { cb: 'rgba(255,255,255,0.09)',  cf: '#c9cace' },
  { cb: 'rgba(176,126,240,0.18)', cf: '#c4a0f5' },
  { cb: 'rgba(240,163,106,0.18)', cf: '#f4a36a' },
];

const DEFAULT_SETTINGS = {
  restoreWindowLayout:  true,
  restoreWindowBounds:  true,
  lazyRestore:          true,
  routingMode:          'inbox',   // 'inbox' | 'project'
  focusExistingTab:     true,
  openSideBySide:       true,
  confirmBulkClose:     true,
  sidebarCollapsed:     false,
  theme:                'system',  // 'system' | 'light' | 'dark'
  keepThreshold:        3,         // # of opens before an Inbox tab is "saved" vs treated as transient history
};

// ─── State ────────────────────────────────────────────────────────────────────

let state = null;
let saveTimer = null;
let spotlightTabId = null;
let dashboardTabId = null;

// In-memory load-timing tracker (reset on service-worker restart — acceptable)
const pendingLoads = new Map(); // chromeTabId → { entryId, startAt, isRestore }

function uid() {
  return crypto.randomUUID();
}

// ─── Persistence ──────────────────────────────────────────────────────────────

async function loadState() {
  const { tabosaurusState } = await chrome.storage.local.get('tabosaurusState');
  if (tabosaurusState && tabosaurusState.projects) {
    state = tabosaurusState;
    // Ensure Inbox always exists
    if (!state.projects['inbox']) {
      state.projects['inbox'] = makeInbox();
      state.projectOrder = ['inbox', ...(state.projectOrder || []).filter(id => id !== 'inbox')];
    }
    state.settings = { ...DEFAULT_SETTINGS, ...(state.settings || {}) };
    state.windowLayouts = state.windowLayouts || {};
    state.viewedProjectId = state.viewedProjectId || 'inbox';
    state.stats = state.stats || { totalMerged: 0, mergeEvents: [] };
    state.urlStats = state.urlStats || {};
    migrateHistorySplit();
  } else {
    state = freshState();
  }
}

// One-time cleanup for installs that predate the history/saved split.
// Old behavior kept an entry for EVERY closed tab, so the Inbox filled with
// duplicates. Here we: (1) seed url-open frequency from whatever entries exist,
// then (2) collapse saved Inbox entries to a single entry per URL (most recent).
// Going forward, onRemoved prunes transient tabs so this never re-accumulates.
function migrateHistorySplit() {
  if (state.migratedHistorySplit) return;

  // (1) Seed frequency: each existing entry is evidence the URL was opened.
  for (const t of Object.values(state.tabs)) {
    if (!t.url) continue;
    const k = normUrl(t.url);
    const s = state.urlStats[k] || { count: 0, lastOpenedAt: 0 };
    s.count += 1;
    s.lastOpenedAt = Math.max(s.lastOpenedAt, t.lastActiveAt || t.addedAt || 0);
    state.urlStats[k] = s;
  }

  // (2) Dedupe saved Inbox entries by URL, keeping the most recently active.
  const seen = {}; // normUrl → entry kept
  for (const t of Object.values(state.tabs)) {
    if (t.liveTabId !== null) continue;            // open tabs: leave alone
    if (t.projectId && t.projectId !== 'inbox') continue; // deliberate saves: leave alone
    if (!t.url) continue;
    const k = normUrl(t.url);
    const keeper = seen[k];
    if (!keeper) { seen[k] = t; continue; }
    const tAt = t.lastActiveAt || t.addedAt || 0;
    const kAt = keeper.lastActiveAt || keeper.addedAt || 0;
    if (tAt > kAt) { delete state.tabs[keeper.id]; seen[k] = t; }
    else           { delete state.tabs[t.id]; }
  }

  // Mark surviving saved Inbox entries that clear the bar as kept.
  for (const t of Object.values(state.tabs)) {
    if (t.liveTabId === null) t.kept = isKeepWorthy(t);
  }

  state.migratedHistorySplit = true;
}

function freshState() {
  return {
    projects: { inbox: makeInbox() },
    projectOrder: ['inbox'],
    tabs: {},
    windowLayouts: {},
    viewedProjectId: 'inbox',
    settings: { ...DEFAULT_SETTINGS },
    stats: { totalMerged: 0, mergeEvents: [] },
    urlStats: {},
    migratedHistorySplit: true,
  };
}

// ─── Export / Import (JSON backup & restore) ───────────────────────────────────

const EXPORT_FORMAT = 'tabosaurus-export';

// Wrap the current state in a versioned envelope so imports can be validated.
function buildExport() {
  return {
    format:     EXPORT_FORMAT,
    version:    chrome.runtime.getManifest().version,
    exportedAt: new Date().toISOString(),
    state,
  };
}

// Accept either a full export envelope or a bare state object; return the state
// or null if it doesn't look like Tabosaurus data.
function extractImportedState(payload) {
  const s = payload && payload.state ? payload.state : payload;
  if (!s || typeof s !== 'object' || !s.projects || typeof s.projects !== 'object') return null;
  return s;
}

// Normalize imported state into a complete, internally-consistent shape:
// guarantee Inbox, fill defaults, and detach live-tab links (the Chrome tab ids
// belonged to another session and mean nothing here).
function sanitizeImported(s) {
  const projects = { ...(s.projects || {}) };
  let projectOrder = Array.isArray(s.projectOrder) ? s.projectOrder.filter(id => projects[id]) : Object.keys(projects);
  if (!projects['inbox']) projects['inbox'] = makeInbox();
  if (!projectOrder.includes('inbox')) projectOrder = ['inbox', ...projectOrder];

  const tabs = {};
  for (const [id, t] of Object.entries(s.tabs || {})) {
    tabs[id] = { ...t, liveTabId: null, liveWindowId: null };
  }

  return {
    projects,
    projectOrder,
    tabs,
    windowLayouts: s.windowLayouts || {},
    viewedProjectId: projects[s.viewedProjectId] ? s.viewedProjectId : 'inbox',
    settings: { ...DEFAULT_SETTINGS, ...(s.settings || {}) },
    stats: s.stats || { totalMerged: 0, mergeEvents: [] },
    urlStats: s.urlStats || {},
    migratedHistorySplit: true,
  };
}

// Replace: the backup becomes the entire state.
function replaceImport(incoming) {
  state = sanitizeImported(incoming);
}

// Merge: fold the backup into the current state without clobbering it.
// New projects are added (existing ids kept as-is); imported tabs are added as
// fresh entries (ids regenerated to avoid collisions); URL frequency accumulates.
function mergeImport(incoming) {
  const inc = sanitizeImported(incoming);

  for (const [id, p] of Object.entries(inc.projects)) {
    if (id === 'inbox') continue;
    if (!state.projects[id]) {
      state.projects[id] = p;
      if (!state.projectOrder.includes(id)) state.projectOrder.push(id);
    }
  }

  for (const t of Object.values(inc.tabs)) {
    const newId = uid();
    const projectId = state.projects[t.projectId] ? t.projectId : 'inbox';
    state.tabs[newId] = {
      ...t, id: newId, projectId,
      liveTabId: null, liveWindowId: null,
      order: Object.keys(state.tabs).length,
    };
  }

  for (const [k, s] of Object.entries(inc.urlStats)) {
    const cur = state.urlStats[k] || { count: 0, lastOpenedAt: 0 };
    cur.count += s.count || 0;
    cur.lastOpenedAt = Math.max(cur.lastOpenedAt, s.lastOpenedAt || 0);
    state.urlStats[k] = cur;
  }
  // Window layouts are intentionally not merged: imported layouts reference the
  // backup's tab ids, which were regenerated above, so they can't be resolved.
}

function makeInbox() {
  return { id: 'inbox', name: 'Inbox', color: '#8b8d98', createdAt: Date.now(), lastActiveAt: Date.now() };
}

function schedSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(commitSave, 400);
}

async function commitSave() {
  clearTimeout(saveTimer);
  await chrome.storage.local.set({ tabosaurusState: state });
}

// ─── Tab utilities ────────────────────────────────────────────────────────────

function findEntryByLiveId(liveTabId) {
  for (const t of Object.values(state.tabs)) {
    if (t.liveTabId === liveTabId) return t;
  }
  return null;
}

// ─── URL frequency (the saved-vs-history differentiator) ──────────────────────

// Normalize so trivial variations (hash, trailing slash) count as the same page.
function normUrl(u) {
  try {
    const x = new URL(u);
    x.hash = '';
    let p = x.pathname.replace(/\/+$/, '');
    return x.origin + p + x.search;
  } catch { return u || ''; }
}

function urlFrequency(url) {
  const s = state.urlStats[normUrl(url)];
  return s ? s.count : 0;
}

// Count one "open" for a URL — but only when an entry's URL actually changes,
// so repeated status updates / SPA churn don't inflate the count.
function recordOpen(entry, url) {
  if (!url) return;
  const k = normUrl(url);
  if (!k) return;
  if (entry && entry._countedUrl === k) return;
  if (entry) entry._countedUrl = k;
  const s = state.urlStats[k] || { count: 0, lastOpenedAt: 0 };
  s.count += 1;
  s.lastOpenedAt = Date.now();
  state.urlStats[k] = s;
}

// A closed tab is worth keeping (vs. discarding as transient history) if the
// user signalled intent (pinned / filed in a project) OR they keep coming back
// to it (open frequency ≥ threshold).
function isKeepWorthy(entry) {
  if (!entry) return false;
  if (entry.pinned) return true;
  if (entry.projectId && entry.projectId !== 'inbox') return true;
  return urlFrequency(entry.url) >= (state.settings?.keepThreshold ?? 3);
}

function tabColors(url, title) {
  const hostname = (() => { try { return new URL(url || '').hostname; } catch { return ''; } })();
  const first = (hostname.replace(/^www\./, '').charAt(0) || (title || '?').charAt(0)).toUpperCase();
  const h = [...(hostname || title || first)].reduce((a, c) => (Math.imul(31, a) + c.charCodeAt(0)) | 0, 0);
  return { letter: first, ...TAB_PALETTE[Math.abs(h) % TAB_PALETTE.length] };
}

function isExtensionUrl(url) {
  return !url || url.startsWith('chrome://') || url.startsWith('chrome-extension://') ||
         url.startsWith('devtools://') || url.startsWith('about:');
}

function createTabEntry({ url, title, favIconUrl, liveTabId, liveWindowId, projectId }) {
  const id = uid();
  const colors = tabColors(url, title);
  const now = Date.now();
  state.tabs[id] = {
    id,
    projectId:    projectId || 'inbox',
    url:          url || '',
    title:        title || '',
    favIconUrl:   favIconUrl || '',
    addedAt:       now,
    lastActiveAt:  now,
    order:         Object.keys(state.tabs).length,
    pinned:        false,
    liveTabId:     liveTabId    ?? null,
    liveWindowId:  liveWindowId ?? null,
    letter:        colors.letter,
    cb:            colors.cb,
    cf:            colors.cf,
    firstLoadMs:   null,
    restoreLoadMs: null,
    restoreCount:  0,
    lastRestoreAt: null,
    kept:          false,
    _countedUrl:   null,
  };
  recordOpen(state.tabs[id], url);
  return id;
}

// ─── Sync live Chrome tabs with our state ─────────────────────────────────────

async function syncLiveTabs() {
  if (!state) return;
  const chromeTabs = await chrome.tabs.query({});
  const liveIds = new Set(chromeTabs.map(t => t.id));

  // Mark entries for tabs that no longer exist
  for (const entry of Object.values(state.tabs)) {
    if (entry.liveTabId !== null && !liveIds.has(entry.liveTabId)) {
      entry.liveTabId    = null;
      entry.liveWindowId = null;
    }
  }

  // Register tabs we don't know about yet
  for (const ct of chromeTabs) {
    if (isExtensionUrl(ct.url)) continue;
    const existing = findEntryByLiveId(ct.id);
    if (!existing) {
      createTabEntry({
        url: ct.url, title: ct.title, favIconUrl: ct.favIconUrl,
        liveTabId: ct.id, liveWindowId: ct.windowId,
        projectId: 'inbox',
      });
    } else {
      existing.liveWindowId = ct.windowId;
      if (ct.title)      existing.title      = ct.title;
      if (ct.url)      { existing.url = ct.url; recordOpen(existing, ct.url); }
      if (ct.favIconUrl) existing.favIconUrl = ct.favIconUrl;
      const c = tabColors(existing.url, existing.title);
      existing.letter = c.letter; existing.cb = c.cb; existing.cf = c.cf;
    }
  }
  schedSave();
}

// ─── Chrome tab event listeners ───────────────────────────────────────────────

chrome.tabs.onCreated.addListener(tab => {
  if (!state) return;
  if (isExtensionUrl(tab.url)) return;
  if (findEntryByLiveId(tab.id)) return;
  const projectId = state.settings.routingMode === 'project'
    ? (state.viewedProjectId || 'inbox')
    : 'inbox';
  const entryId = createTabEntry({
    url: tab.url || '', title: tab.title || '',
    favIconUrl: tab.favIconUrl || '',
    liveTabId: tab.id, liveWindowId: tab.windowId,
    projectId,
  });
  pendingLoads.set(tab.id, { entryId, startAt: Date.now(), isRestore: false });
  schedSave();
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!state) return;
  const entry = findEntryByLiveId(tabId);
  if (!entry) {
    // Tab we don't know (opened before extension installed, or navigated to new page)
    if (changeInfo.status === 'complete' && !isExtensionUrl(tab.url)) {
      const entryId = createTabEntry({
        url: tab.url, title: tab.title, favIconUrl: tab.favIconUrl,
        liveTabId: tab.id, liveWindowId: tab.windowId, projectId: 'inbox',
      });
      // Record initial load for tabs we discover mid-load (no onCreated start time)
      const pending = pendingLoads.get(tabId);
      if (pending) {
        const e = state.tabs[pending.entryId];
        if (e && e.firstLoadMs === null) e.firstLoadMs = Date.now() - pending.startAt;
        pendingLoads.delete(tabId);
      }
      schedSave();
    }
    return;
  }
  // Record load completion timing
  if (changeInfo.status === 'complete') {
    const pending = pendingLoads.get(tabId);
    if (pending) {
      const ms = Date.now() - pending.startAt;
      const e = state.tabs[pending.entryId];
      if (e) {
        if (pending.isRestore) {
          const prev  = e.restoreLoadMs ?? ms;
          const count = e.restoreCount  || 0;
          e.restoreLoadMs = Math.round((prev * count + ms) / (count + 1));
          e.restoreCount  = count + 1;
          e.lastRestoreAt = Date.now();
        } else {
          if (e.firstLoadMs === null) e.firstLoadMs = ms;
        }
      }
      pendingLoads.delete(tabId);
    }
  }
  if (changeInfo.url)      { entry.url = changeInfo.url; recordOpen(entry, changeInfo.url); }
  if (tab.title)             entry.title      = tab.title;
  if (tab.favIconUrl)        entry.favIconUrl = tab.favIconUrl;
  entry.liveWindowId = tab.windowId;
  const c = tabColors(entry.url, entry.title);
  entry.letter = c.letter; entry.cb = c.cb; entry.cf = c.cf;
  schedSave();
});

chrome.tabs.onRemoved.addListener(tabId => {
  if (!state) return;
  const entry = findEntryByLiveId(tabId);
  if (!entry) return;            // already detached by an explicit close flow → leave it
  entry.liveTabId    = null;
  entry.liveWindowId = null;
  pendingLoads.delete(tabId);

  // Differentiator: keep tabs the user signalled intent for or keeps returning
  // to; discard one-off browsing immediately so the Inbox doesn't fill with
  // history/duplicates.
  if (isKeepWorthy(entry)) {
    entry.kept = true;
  } else {
    delete state.tabs[entry.id];
  }
  schedSave();
});

chrome.tabs.onMoved.addListener((tabId, info) => {
  if (!state) return;
  const entry = findEntryByLiveId(tabId);
  if (entry) { entry.liveWindowId = info.windowId; schedSave(); }
});

chrome.tabs.onAttached.addListener((tabId, info) => {
  if (!state) return;
  const entry = findEntryByLiveId(tabId);
  if (entry) { entry.liveWindowId = info.newWindowId; schedSave(); }
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  if (!state) return;
  const entry = findEntryByLiveId(tabId);
  if (entry) { entry.lastActiveAt = Date.now(); schedSave(); }
});

// ─── Keyboard commands ────────────────────────────────────────────────────────

chrome.commands.onCommand.addListener(async cmd => {
  if (!state) await loadState();
  if (cmd === 'open-spotlight') await openSpotlight();
  if (cmd === 'open-dashboard') await openDashboard();
});

// Toolbar icon click → open dashboard
chrome.action.onClicked.addListener(async () => {
  if (!state) await loadState();
  await openDashboard();
});

// ─── Spotlight overlay ────────────────────────────────────────────────────────

function isRestrictedUrl(url) {
  if (!url) return true;
  return url.startsWith('chrome://') ||
         url.startsWith('chrome-extension://') ||
         url.startsWith('devtools://') ||
         url.startsWith('about:') ||
         url.startsWith('edge://') ||
         url.startsWith('brave://') ||
         url === 'chrome://newtab/';
}

async function openSpotlight() {
  // Try to inject the frameless overlay into the active tab
  let injected = false;
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (activeTab && !isRestrictedUrl(activeTab.url)) {
      await chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        files:  ['spotlight/overlay.js'],
      });
      injected = true;
    }
  } catch (e) {
    console.warn('[Tabosaurus] overlay inject failed, falling back to popup:', e.message);
  }

  if (injected) return;

  // Fallback: full-screen tab (for restricted pages like chrome://, new tab, etc.)
  // Opens spotlight.html styled as an overlay — no OS window chrome, no traffic lights.
  if (spotlightTabId !== null) {
    try {
      const t = await chrome.tabs.get(spotlightTabId);
      await chrome.tabs.update(spotlightTabId, { active: true });
      await chrome.windows.update(t.windowId, { focused: true });
      return;
    } catch { spotlightTabId = null; }
  }
  const tab = await chrome.tabs.create({ url: chrome.runtime.getURL('spotlight/spotlight.html') });
  spotlightTabId = tab.id;
  const cleanup = tId => {
    if (tId === spotlightTabId) { spotlightTabId = null; chrome.tabs.onRemoved.removeListener(cleanup); }
  };
  chrome.tabs.onRemoved.addListener(cleanup);
}

// ─── Dashboard tab ────────────────────────────────────────────────────────────

async function openDashboard() {
  if (dashboardTabId !== null) {
    try {
      const tab = await chrome.tabs.get(dashboardTabId);
      await chrome.tabs.update(dashboardTabId, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
      return;
    } catch { dashboardTabId = null; }
  }
  const tab = await chrome.tabs.create({ url: chrome.runtime.getURL('dashboard/dashboard.html') });
  dashboardTabId = tab.id;
  const cleanup = tId => { if (tId === dashboardTabId) { dashboardTabId = null; chrome.tabs.onRemoved.removeListener(cleanup); } };
  chrome.tabs.onRemoved.addListener(cleanup);
}

// ─── Message handler ──────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (!state) await loadState();

    switch (msg.type) {

      // ── Read ──────────────────────────────────────────────────────────────
      case 'getState':
        sendResponse({ ok: true, state });
        break;

      // ── Navigation ────────────────────────────────────────────────────────
      case 'openSpotlight':
        await openSpotlight();
        sendResponse({ ok: true });
        break;

      case 'openUrl': {
        await chrome.tabs.create({ url: msg.url });
        sendResponse({ ok: true });
        break;
      }

      case 'getDuplicateCount': {
        const groups = {};
        for (const entry of Object.values(state.tabs)) {
          if (!entry.url) continue;
          (groups[entry.url] = groups[entry.url] || []).push(entry);
        }
        let dupUrls = 0, extraTabs = 0;
        for (const entries of Object.values(groups)) {
          if (entries.length <= 1) continue;
          const live  = entries.filter(e => e.liveTabId !== null);
          const saved = entries.filter(e => e.liveTabId === null);
          const willDelete =
            (live.length > 1 ? live.length - 1 : 0) +
            (live.length > 0 ? saved.length : Math.max(0, saved.length - 1));
          if (willDelete > 0) { dupUrls++; extraTabs += willDelete; }
        }
        sendResponse({ ok: true, dupUrls, extraTabs });
        break;
      }

      case 'mergeDuplicates': {
        // Group entries by URL
        const groups = {};
        for (const entry of Object.values(state.tabs)) {
          if (!entry.url) continue;
          (groups[entry.url] = groups[entry.url] || []).push(entry);
        }
        const liveToClose = [];
        const toDelete    = [];
        for (const entries of Object.values(groups)) {
          if (entries.length <= 1) continue;
          // Separate live (open in browser) vs saved
          const live  = entries.filter(e => e.liveTabId !== null);
          const saved = entries.filter(e => e.liveTabId === null);

          // Among live: keep the most recently active, close/remove the rest
          if (live.length > 1) {
            live.sort((a, b) => (b.lastActiveAt ?? b.addedAt) - (a.lastActiveAt ?? a.addedAt));
            for (let i = 1; i < live.length; i++) {
              liveToClose.push(live[i].liveTabId);
              toDelete.push(live[i].id);
            }
          }

          // Among saved: if there's already a live entry keeping the URL, remove all saved dupes;
          // otherwise keep the most recently active saved entry, remove the rest
          const keeperIsLive = live.length > 0;
          if (keeperIsLive) {
            for (const s of saved) toDelete.push(s.id);
          } else if (saved.length > 1) {
            saved.sort((a, b) => (b.lastActiveAt ?? b.addedAt) - (a.lastActiveAt ?? a.addedAt));
            for (let i = 1; i < saved.length; i++) toDelete.push(saved[i].id);
          }
        }
        if (liveToClose.length) try { await chrome.tabs.remove(liveToClose); } catch {}
        for (const id of toDelete) delete state.tabs[id];
        if (toDelete.length) {
          if (!state.stats) state.stats = { totalMerged: 0, mergeEvents: [] };
          state.stats.totalMerged = (state.stats.totalMerged || 0) + toDelete.length;
          state.stats.mergeEvents = state.stats.mergeEvents || [];
          state.stats.mergeEvents.push({ at: Date.now(), count: toDelete.length });
          if (state.stats.mergeEvents.length > 365) state.stats.mergeEvents = state.stats.mergeEvents.slice(-365);
          await commitSave();
        }
        sendResponse({ ok: true, merged: toDelete.length });
        break;
      }

      case 'deleteHistory': {
        try { await chrome.history.deleteUrl({ url: msg.url }); } catch {}
        sendResponse({ ok: true });
        break;
      }

      case 'searchHistory': {
        const { query: hq, maxResults: hMax } = msg;
        const results = await chrome.history.search({
          text:       hq || '',
          maxResults: (hMax || 8) * 3, // fetch more, filter client-side
          startTime:  0,
        });

        // Enrich each history item with a favicon from stored tab entries (match by hostname)
        const hostFavicons = {};
        for (const entry of Object.values(state.tabs)) {
          if (!entry.favIconUrl || !entry.url) continue;
          if (!entry.favIconUrl.startsWith('https://') && !entry.favIconUrl.startsWith('data:')) continue;
          try {
            const h = new URL(entry.url).hostname;
            if (!hostFavicons[h]) hostFavicons[h] = entry.favIconUrl;
          } catch {}
        }
        const enriched = results.map(item => {
          let favIconUrl = '';
          try { favIconUrl = hostFavicons[new URL(item.url).hostname] || ''; } catch {}
          return { ...item, favIconUrl };
        });

        sendResponse({ ok: true, results: enriched });
        break;
      }

      case 'searchBookmarks': {
        const { query: bq, maxResults: bMax } = msg;
        let results = [];
        try {
          results = await chrome.bookmarks.search(bq || '');
        } catch {}
        // Only keep leaf nodes (actual bookmarks, not folders) with a URL
        const leaves = results.filter(b => b.url);
        // Enrich with favicons
        const hostFavicons2 = {};
        for (const entry of Object.values(state.tabs)) {
          if (!entry.favIconUrl || !entry.url) continue;
          if (!entry.favIconUrl.startsWith('https://') && !entry.favIconUrl.startsWith('data:')) continue;
          try {
            const h = new URL(entry.url).hostname;
            if (!hostFavicons2[h]) hostFavicons2[h] = entry.favIconUrl;
          } catch {}
        }
        const enriched2 = leaves.slice(0, bMax || 6).map(b => {
          let favIconUrl = '';
          try { favIconUrl = hostFavicons2[new URL(b.url).hostname] || ''; } catch {}
          return { url: b.url, title: b.title || b.url, favIconUrl };
        });
        sendResponse({ ok: true, results: enriched2 });
        break;
      }

      case 'openDashboard':
        await openDashboard();
        sendResponse({ ok: true });
        break;

      // ── Project CRUD ──────────────────────────────────────────────────────
      case 'createProject': {
        const { name, color } = msg;
        const id = uid();
        const colorIdx = state.projectOrder.filter(p => p !== 'inbox').length % PROJECT_COLORS.length;
        state.projects[id] = {
          id, name: name.trim(),
          color: color || PROJECT_COLORS[colorIdx],
          createdAt: Date.now(), lastActiveAt: Date.now(),
        };
        state.projectOrder.push(id);
        await commitSave();
        sendResponse({ ok: true, projectId: id });
        break;
      }

      case 'renameProject': {
        const { projectId, name } = msg;
        if (state.projects[projectId]) { state.projects[projectId].name = name.trim(); await commitSave(); }
        sendResponse({ ok: true });
        break;
      }

      case 'recolorProject': {
        const { projectId, color } = msg;
        if (state.projects[projectId]) { state.projects[projectId].color = color; await commitSave(); }
        sendResponse({ ok: true });
        break;
      }

      case 'deleteProject': {
        const { projectId } = msg;
        if (projectId === 'inbox') { sendResponse({ ok: false, error: 'Cannot delete Inbox' }); break; }
        for (const t of Object.values(state.tabs)) {
          if (t.projectId === projectId) t.projectId = 'inbox';
        }
        delete state.projects[projectId];
        state.projectOrder = state.projectOrder.filter(id => id !== projectId);
        delete state.windowLayouts[projectId];
        if (state.viewedProjectId === projectId) state.viewedProjectId = 'inbox';
        await commitSave();
        sendResponse({ ok: true });
        break;
      }

      case 'reorderProjects': {
        // msg.order = full array of project IDs
        state.projectOrder = msg.order;
        await commitSave();
        sendResponse({ ok: true });
        break;
      }

      // ── Tab assignment ────────────────────────────────────────────────────
      case 'assignTab': {
        const { tabEntryId, toProjectId } = msg;
        if (state.tabs[tabEntryId]) {
          state.tabs[tabEntryId].projectId = toProjectId;
          await commitSave();
        }
        sendResponse({ ok: true });
        break;
      }

      case 'assignTabs': {
        const { tabEntryIds, toProjectId } = msg;
        for (const id of tabEntryIds) {
          if (state.tabs[id]) state.tabs[id].projectId = toProjectId;
        }
        await commitSave();
        sendResponse({ ok: true });
        break;
      }

      // ── Tab focus/open ────────────────────────────────────────────────────
      case 'focusTab': {
        const { tabEntryId } = msg;
        const entry = state.tabs[tabEntryId];
        if (!entry) { sendResponse({ ok: false, error: 'Entry not found' }); break; }

        if (entry.liveTabId !== null && state.settings.focusExistingTab) {
          try {
            await chrome.tabs.update(entry.liveTabId, { active: true });
            if (entry.liveWindowId) await chrome.windows.update(entry.liveWindowId, { focused: true });
            sendResponse({ ok: true, action: 'focused' });
            break;
          } catch {
            entry.liveTabId = null; entry.liveWindowId = null;
          }
        }
        // Open fresh — stamp start time to measure restore load
        const restoreStart = Date.now();
        const newTab = await chrome.tabs.create({ url: entry.url });
        pendingLoads.set(newTab.id, { entryId: tabEntryId, startAt: restoreStart, isRestore: true });
        entry.liveTabId    = newTab.id;
        entry.liveWindowId = newTab.windowId;
        entry._countedUrl  = null;          // a deliberate re-open is a fresh visit
        recordOpen(entry, entry.url);
        schedSave();
        sendResponse({ ok: true, action: 'opened' });
        break;
      }

      // ── Tab close ─────────────────────────────────────────────────────────
      case 'closeTab': {
        const { tabEntryId } = msg;
        const entry = state.tabs[tabEntryId];
        if (entry?.liveTabId !== null) {
          try { await chrome.tabs.remove(entry.liveTabId); } catch {}
          entry.liveTabId = null; entry.liveWindowId = null;
          schedSave();
        }
        sendResponse({ ok: true });
        break;
      }

      case 'bulkCloseTabs': {
        const { tabEntryIds } = msg;
        const liveIds = tabEntryIds
          .map(id => state.tabs[id])
          .filter(t => t?.liveTabId !== null)
          .map(t => t.liveTabId);
        // Detach entries BEFORE removing the live tabs so onRemoved's transient
        // prune can't fire — explicit bulk close keeps entries as saved.
        for (const id of tabEntryIds) {
          if (state.tabs[id]) {
            state.tabs[id].liveTabId = null;
            state.tabs[id].liveWindowId = null;
            state.tabs[id].kept = true;
          }
        }
        if (liveIds.length) try { await chrome.tabs.remove(liveIds); } catch {}
        schedSave();
        sendResponse({ ok: true });
        break;
      }

      case 'removeTabEntries': {
        // Remove from state entirely (close if live)
        const { tabEntryIds } = msg;
        const liveIds = tabEntryIds
          .map(id => state.tabs[id])
          .filter(t => t?.liveTabId !== null)
          .map(t => t.liveTabId);
        if (liveIds.length) try { await chrome.tabs.remove(liveIds); } catch {}
        for (const id of tabEntryIds) delete state.tabs[id];
        schedSave();
        sendResponse({ ok: true });
        break;
      }

      // ── Window management ─────────────────────────────────────────────────
      case 'openSideBySide': {
        const { tabEntryIds } = msg;
        const entries = tabEntryIds.map(id => state.tabs[id]).filter(Boolean).slice(0, 6);
        if (entries.length < 2) { sendResponse({ ok: false, error: 'Need ≥ 2 tabs' }); break; }
        const half = Math.round(1920 / 2);
        const h    = 1080 - 90;
        const mid  = Math.ceil(entries.length / 2);
        await chrome.windows.create({ url: entries.slice(0, mid).map(t => t.url),   left: 0,    top: 0, width: half, height: h });
        await chrome.windows.create({ url: entries.slice(mid).map(t => t.url),      left: half, top: 0, width: half, height: h });
        sendResponse({ ok: true });
        break;
      }

      // Gather every open tab from all normal windows into a single window.
      // Explicit, user-invoked (the manager never reorganizes windows on its own).
      case 'mergeWindows': {
        const wins = await chrome.windows.getAll({ populate: true });
        const normals = wins.filter(w => w.type === 'normal' && Array.isArray(w.tabs));
        if (normals.length <= 1) {
          sendResponse({ ok: true, merged: 0, windows: normals.length });
          break;
        }
        // Target = the window with the most tabs, so we move the fewest tabs.
        let target = normals[0];
        for (const w of normals) if (w.tabs.length > target.tabs.length) target = w;

        const toMove = [];
        for (const w of normals) {
          if (w.id === target.id) continue;
          for (const t of w.tabs) toMove.push(t.id);   // preserves per-window order
        }
        if (toMove.length) {
          try { await chrome.tabs.move(toMove, { windowId: target.id, index: -1 }); } catch (e) {
            console.warn('[Tabosaurus] mergeWindows move failed:', e.message);
          }
          for (const id of toMove) {
            const entry = findEntryByLiveId(id);
            if (entry) entry.liveWindowId = target.id;
          }
          try { await chrome.windows.update(target.id, { focused: true }); } catch {}
          schedSave();
        }
        sendResponse({ ok: true, merged: toMove.length, windowId: target.id, windows: normals.length });
        break;
      }

      // ── Project restore ───────────────────────────────────────────────────
      case 'restoreProject': {
        const { projectId } = msg;
        const projectTabs  = Object.values(state.tabs).filter(t => t.projectId === projectId && t.liveTabId === null);
        if (!projectTabs.length) { sendResponse({ ok: true, note: 'No closed tabs to restore' }); break; }

        const layout = state.windowLayouts[projectId];
        if (layout?.windows?.length && state.settings.restoreWindowLayout) {
          for (const win of layout.windows) {
            const urls = win.tabIds.map(id => state.tabs[id]?.url).filter(Boolean);
            if (!urls.length) continue;
            const bounds = state.settings.restoreWindowBounds && win.bounds ? win.bounds : {};
            const newWin = await chrome.windows.create({ url: urls, ...bounds });
            newWin.tabs?.forEach((ct, i) => {
              const entryId = win.tabIds[i];
              if (state.tabs[entryId]) {
                state.tabs[entryId].liveTabId    = ct.id;
                state.tabs[entryId].liveWindowId = newWin.id;
              }
            });
          }
        } else if (state.settings.lazyRestore) {
          const first = projectTabs[0];
          const ct    = await chrome.tabs.create({ url: first.url });
          first.liveTabId    = ct.id;
          first.liveWindowId = ct.windowId;
        } else {
          const urls   = projectTabs.map(t => t.url).slice(0, 50);
          const newWin = await chrome.windows.create({ url: urls });
          newWin.tabs?.forEach((ct, i) => {
            if (projectTabs[i]) {
              projectTabs[i].liveTabId    = ct.id;
              projectTabs[i].liveWindowId = newWin.id;
            }
          });
        }
        if (state.projects[projectId]) state.projects[projectId].lastActiveAt = Date.now();
        schedSave();
        sendResponse({ ok: true });
        break;
      }

      // ── Close everything safely ───────────────────────────────────────────
      case 'closeSafely': {
        const allChromeTabs = await chrome.tabs.query({});

        // Build per-project window layout snapshot
        const projWinMap = {};
        for (const ct of allChromeTabs) {
          if (isExtensionUrl(ct.url)) continue;
          const entry = findEntryByLiveId(ct.id);
          if (!entry) continue;
          const pid = entry.projectId;
          if (!projWinMap[pid]) projWinMap[pid] = {};
          if (!projWinMap[pid][ct.windowId]) projWinMap[pid][ct.windowId] = [];
          projWinMap[pid][ct.windowId].push(entry.id);
        }

        // Capture window bounds
        for (const [pid, wins] of Object.entries(projWinMap)) {
          const windows = [];
          for (const [winId, tabIds] of Object.entries(wins)) {
            let bounds = null;
            try {
              const w = await chrome.windows.get(parseInt(winId));
              bounds = { left: w.left, top: w.top, width: w.width, height: w.height };
            } catch {}
            windows.push({ tabIds, bounds });
          }
          state.windowLayouts[pid] = { windows };
        }

        // Mark all entries as closed
        for (const entry of Object.values(state.tabs)) {
          entry.liveTabId    = null;
          entry.liveWindowId = null;
        }
        await commitSave();

        // Close all non-extension tabs
        const toClose = allChromeTabs.filter(t => !isExtensionUrl(t.url)).map(t => t.id);
        if (toClose.length) try { await chrome.tabs.remove(toClose); } catch {}
        sendResponse({ ok: true });
        break;
      }

      // ── Settings ──────────────────────────────────────────────────────────
      case 'updateSettings': {
        state.settings = { ...state.settings, ...msg.settings };
        await commitSave();
        sendResponse({ ok: true });
        break;
      }

      // ── Export / Import (JSON backup & restore) ─────────────────────────────
      case 'exportData': {
        sendResponse({ ok: true, payload: buildExport() });
        break;
      }

      case 'importData': {
        const incoming = extractImportedState(msg.payload);
        if (!incoming) {
          sendResponse({ ok: false, error: 'Not a valid Tabosaurus backup file.' });
          break;
        }
        const mode = msg.mode === 'merge' ? 'merge' : 'replace';
        if (mode === 'merge') mergeImport(incoming);
        else                  replaceImport(incoming);
        await commitSave();
        // Re-register tabs that are actually open right now so the live view is
        // accurate after the import.
        await syncLiveTabs();
        sendResponse({ ok: true, mode, projects: Object.keys(state.projects).length, tabs: Object.keys(state.tabs).length });
        break;
      }

      // ── View tracking ─────────────────────────────────────────────────────
      case 'setViewedProject': {
        state.viewedProjectId = msg.projectId;
        if (state.projects[msg.projectId]) {
          state.projects[msg.projectId].lastActiveAt = Date.now();
        }
        // No need to persist every hover; debounce via schedSave
        schedSave();
        sendResponse({ ok: true });
        break;
      }

      default:
        sendResponse({ ok: false, error: `Unknown message: ${msg.type}` });
    }
  })().catch(e => {
    console.error('[Tabosaurus background error]', e);
    sendResponse({ ok: false, error: e.message });
  });
  return true; // keep message channel open for async responses
});

// ─── Install / startup ────────────────────────────────────────────────────────

async function disableSidePanelClick() {
  // Ensure the toolbar icon always fires onClicked (opens dashboard),
  // not the side panel, regardless of any previously persisted setting.
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
  } catch {}
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await loadState();
  await syncLiveTabs();
  await disableSidePanelClick();
  console.log(`[Tabosaurus] ${reason === 'install' ? 'Installed' : 'Updated'}. ${Object.keys(state.tabs).length} tabs tracked.`);
});

chrome.runtime.onStartup.addListener(async () => {
  await loadState();
  await syncLiveTabs();
  await disableSidePanelClick();
  console.log(`[Tabosaurus] Started. ${Object.keys(state.tabs).length} tab entries loaded.`);
});

// Self-init in case the service worker wakes without going through the above
(async () => {
  if (!state) await loadState();
})();
