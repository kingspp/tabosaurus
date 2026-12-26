// background.js — Tabosaurus Service Worker (Manifest V3)
'use strict';

// ─── Constants ────────────────────────────────────────────────────────────────

const PROJECT_COLORS = [
  '#e0a13a','#4aa3e8','#e0556f','#3ac08a',
  '#9a6ff5','#7c83ff','#ec7d90','#5ed0a4',
  '#c4a0f5','#6fb6ee','#f4a36a','#60c8b8',
];

const isColor = c => typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c);
const isOpenableUrl = u => { try { return !['javascript:', 'data:', 'blob:', 'filesystem:', 'vbscript:'].includes(new URL(u).protocol); } catch { return false; } };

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
  routingMode:          'project', // 'inbox' | 'project' — default: new tabs land in the active project
  focusExistingTab:     true,
  openSideBySide:       true,
  confirmBulkClose:     true,
  pageIndicator:        true,      // show the active-project pill on every page
  theme:                'system',  // 'system' | 'light' | 'dark'
  keepThreshold:        3,         // # of opens before an Inbox tab is "saved" vs treated as transient history
  spotlightResultLimit: 10,        // max tabs shown in spotlight with no search query
  flagNotificationTabs: true,      // surface tabs with unread badges / playing audio in spotlight
  inheritOpenerProject: true,      // a tab opened from another tab joins the opener's project
  spotlightProjectBoost: true,     // spotlight ranks the current tab's project first
  numberedTabShortcuts: false,     // show 1-5 badges in spotlight and jump to a result by pressing its number
  mergeCloseUrls:       [],        // regex strings; tabs whose URL matches are closed by "Merge duplicates"
  sensitiveMarkers:     true,      // red favicon on sensitive tabs (inert until something is marked)
  sensitiveWindow:      false,     // auto-move sensitive tabs into one dedicated window
  sensitiveUrls:        [],        // regex strings; tabs whose URL matches are sensitive
  spotlightHideUrls:    [],        // URL rules; tabs whose URL matches are hidden from Spotlight
  urlStatsRetentionDays: 90,       // drop open-counts below keepThreshold untouched this long; 0 = never prune
  starPrompt:           true,      // one-time "star on GitHub" ask on the dashboard; on by default (owner-approved exception to off-by-default)
};

// Star prompt: ask once Tabosaurus has proven itself locally. Nothing is sent anywhere.
const STAR_AFTER_MS  = 7 * 86_400_000;
const STAR_SNOOZE_MS = 30 * 86_400_000;
const starState = () => (state.starPrompt ||= { since: Date.now(), snoozedUntil: 0, done: false });
function starPromptDue(now = Date.now()) {
  const sp = starState();
  const earned = (state.stats?.totalMerged || 0) >= 25 || state.projectOrder.length - 1 >= 3;
  return !!state.settings.starPrompt && !sp.done && now - sp.since >= STAR_AFTER_MS && now >= sp.snoozedUntil && earned;
}

// URL rules: {type:'domain'|'startswith'|'contains'|'regex', value, enabled}.
// A bare string (legacy) is a regex rule. Returns a url => bool test, or null if unusable.
const RULE_TYPES = ['domain', 'startswith', 'contains', 'regex'];
function ruleTest(r) {
  const v = r.value.toLowerCase();
  switch (r.type) {
    case 'domain': return url => { try { const h = new URL(url).hostname.toLowerCase(); return h === v || h.endsWith('.' + v); } catch { return false; } };
    case 'startswith': return url => url.toLowerCase().startsWith(v);
    case 'contains': return url => url.toLowerCase().includes(v);
    default: try { const re = new RegExp(r.value); return url => re.test(url); } catch { return null; }
  }
}
const toRule = x => typeof x === 'string' ? { type: 'regex', value: x, enabled: true } : x;

// Predicate for URLs matching any enabled rule in `list` (unusable rules ignored).
function urlMatcher(list) {
  const tests = (list || []).map(toRule).filter(r => r && r.enabled !== false && r.value).map(ruleTest).filter(Boolean);
  return url => tests.some(t => t(url));
}
const mergeCloseMatcher = () => urlMatcher(state.settings.mergeCloseUrls);
const sensitiveMatcher  = () => urlMatcher(state.settings.sensitiveUrls);
const spotlightHideMatcher = () => urlMatcher(state.settings.spotlightHideUrls);

// Normalize to rule objects: trim, drop blanks, unknown types and regexes that don't compile.
function cleanRules(list) {
  return (Array.isArray(list) ? list : []).map(toRule).filter(r => r && typeof r === 'object')
    .map(r => ({ type: r.type, value: String(r.value ?? '').trim(), enabled: r.enabled !== false }))
    .filter(r => r.value && RULE_TYPES.includes(r.type) && ruleTest(r));
}

// Returns a normalized copy of a (partial) settings object — only keys present are touched.
function normalizeSettings(obj) {
  const out = { ...obj };
  if ('keepThreshold' in out) {
    const n = Math.round(Number(out.keepThreshold));
    out.keepThreshold = Number.isFinite(n) ? Math.min(20, Math.max(1, n)) : DEFAULT_SETTINGS.keepThreshold;
  }
  if ('spotlightResultLimit' in out) {
    const n = Math.round(Number(out.spotlightResultLimit));
    out.spotlightResultLimit = Number.isFinite(n) ? Math.min(50, Math.max(1, n)) : DEFAULT_SETTINGS.spotlightResultLimit;
  }
  if ('mergeCloseUrls' in out) out.mergeCloseUrls = cleanRules(out.mergeCloseUrls);
  if ('sensitiveUrls'  in out) out.sensitiveUrls  = cleanRules(out.sensitiveUrls);
  if ('spotlightHideUrls' in out) out.spotlightHideUrls = cleanRules(out.spotlightHideUrls);
  return out;
}

// Which tracked entries a merge would close/remove: rule matches plus duplicate extras.
function planMerge(matches) {
  // Group entries by normalized URL (hash/trailing-slash variants are the same page)
  const groups = {};
  const liveToClose = [];
  const toDelete    = [];
  for (const entry of Object.values(state.tabs)) {
    if (!entry.url) continue;
    if (matches(entry.url)) {   // user-listed URLs: close/remove outright, no dedupe
      if (entry.liveTabId !== null) liveToClose.push(entry.liveTabId);
      toDelete.push(entry.id);
      continue;
    }
    const k = normUrl(entry.url);
    (groups[k] = groups[k] || []).push(entry);
  }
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
  return { liveToClose, toDelete };
}

// Open tabs we don't track (chrome://newtab etc.) that match a mergeCloseUrls pattern.
// Skips only the tab the user is looking at (active tab of the focused window).
async function untrackedMergeCloseTabs(matches) {
  const tracked = new Set(Object.values(state.tabs).map(e => e.liveTabId));
  const [current] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return (await chrome.tabs.query({})).filter(t => {
    const url = t.url || t.pendingUrl;
    return url && t.id !== current?.id && !tracked.has(t.id) && matches(url);
  });
}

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
    state.settings = normalizeSettings({ ...DEFAULT_SETTINGS, ...(state.settings || {}) });
    fixProjectColors(state.projects);
    state.windowLayouts = state.windowLayouts || {};
    state.viewedProjectId = state.viewedProjectId || 'inbox';
    state.stats = state.stats || { totalMerged: 0, mergeEvents: [] };
    state.urlStats = state.urlStats || {};
    migrateHistorySplit();
    const retentionDays = state.settings.urlStatsRetentionDays;
    if (retentionDays > 0) pruneUrlStats(retentionDays * 86_400_000);
    ensureRuntimeFields();
    recomputeSensitive();
    // One-time: adopt active-project routing as the default workflow. Runs once;
    // if the user later switches back to Inbox-first in Settings, it stays.
    if (!state.routingDefaultV2) {
      state.settings.routingMode = 'project';
      state.routingDefaultV2 = true;
    }
  } else {
    state = freshState();
  }
  starState();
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

// Runtime-only fields (never imported): the dedicated window and Share mode.
function ensureRuntimeFields() {
  if (state.sensitiveWindowId === undefined) state.sensitiveWindowId = null;
  state.shareMode = { on: false, curtainTabId: null, prevActiveTabId: null, ...(state.shareMode || {}) };
}

function freshState() {
  return {
    sensitiveWindowId: null,
    shareMode: { on: false, curtainTabId: null, prevActiveTabId: null },
    projects: { inbox: makeInbox() },
    projectOrder: ['inbox'],
    tabs: {},
    windowLayouts: {},
    viewedProjectId: 'inbox',
    settings: { ...DEFAULT_SETTINGS },
    stats: { totalMerged: 0, mergeEvents: [] },
    urlStats: {},
    migratedHistorySplit: true,
    routingDefaultV2: true,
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

// Reset any project color that isn't a hex string (colors are interpolated into HTML/CSS by the UIs).
function fixProjectColors(projects) {
  let i = 0;
  for (const p of Object.values(projects)) {
    if (p && !isColor(p.color)) p.color = p.id === 'inbox' ? '#8b8d98' : PROJECT_COLORS[i++ % PROJECT_COLORS.length];
  }
}

// Normalize imported state into a complete, internally-consistent shape:
// guarantee Inbox, fill defaults, and detach live-tab links (the Chrome tab ids
// belonged to another session and mean nothing here).
function sanitizeImported(s) {
  const projects = Object.fromEntries(Object.entries(s.projects || {}).map(([k, p]) => [k, { ...p }]));
  fixProjectColors(projects);
  let projectOrder = Array.isArray(s.projectOrder) ? s.projectOrder.filter(id => projects[id]) : Object.keys(projects);
  if (!projects['inbox']) projects['inbox'] = makeInbox();
  if (!projectOrder.includes('inbox')) projectOrder = ['inbox', ...projectOrder];

  const tabs = {};
  for (const [id, t] of Object.entries(s.tabs || {})) {
    tabs[id] = { ...t, liveTabId: null, liveWindowId: null, unreadCount: 0, audible: false };
    if (!TAB_PALETTE.some(c => c.cb === t.cb && c.cf === t.cf)) Object.assign(tabs[id], tabColors(t.url, t.title));
  }

  return {
    projects,
    projectOrder,
    tabs,
    windowLayouts: s.windowLayouts || {},
    viewedProjectId: projects[s.viewedProjectId] ? s.viewedProjectId : 'inbox',
    settings: normalizeSettings({ ...DEFAULT_SETTINGS, ...(s.settings || {}) }),
    stats: {
      totalMerged: Number.isFinite(Number(s.stats?.totalMerged)) && Number(s.stats.totalMerged) >= 0 ? Number(s.stats.totalMerged) : 0,
      mergeEvents: (Array.isArray(s.stats?.mergeEvents) ? s.stats.mergeEvents : [])
        .filter(e => e && Number.isFinite(e.at) && Number.isFinite(e.count))
        .map(e => ({ at: Number(e.at), count: Number(e.count) })).slice(-365),
    },
    urlStats: s.urlStats || {},
    migratedHistorySplit: true,
    routingDefaultV2: true,
  };
}

// Replace: the backup becomes the entire state.
function replaceImport(incoming) {
  const { sensitiveWindowId, shareMode, starPrompt } = state;   // runtime fields (and the star answer) survive an import
  state = { ...sanitizeImported(incoming), sensitiveWindowId, shareMode, starPrompt };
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

// Drop open-counts that can't change a keep decision: below keepThreshold, not
// the URL of any entry, and (when maxAgeMs is given) untouched for that long.
function pruneUrlStats(maxAgeMs = 0) {
  const threshold = state.settings?.keepThreshold ?? 3;
  const cutoff = Date.now() - maxAgeMs;
  const owned = new Set(Object.values(state.tabs).map(e => normUrl(e.url)));
  for (const [k, s] of Object.entries(state.urlStats)) {
    if (s.count < threshold && (s.lastOpenedAt || 0) < cutoff && !owned.has(k)) delete state.urlStats[k];
  }
}

async function commitSave() {
  clearTimeout(saveTimer);
  try {
    await chrome.storage.local.set({ tabosaurusState: state });
  } catch (err) {
    // Likely the ~10 MB quota: shed all low-count urlStats and retry once.
    console.error('Tabosaurus: state write failed, pruning urlStats and retrying', err);
    try {
      pruneUrlStats();
      await chrome.storage.local.set({ tabosaurusState: state });
    } catch (err2) {
      console.error('Tabosaurus: state write failed again, giving up', err2);
    }
  }
  updateActionBadge(); // keep the toolbar badge in sync with the active project
}

// ─── Active-project toolbar badge ─────────────────────────────────────────────

// Short, legible label for the icon badge (max ~3 chars Chrome will show).
function projectAbbrev(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

// Stamp the active project onto the toolbar icon so it's visible on every page.
// Inbox (the neutral default) shows no badge to keep the icon clean.
async function updateActionBadge() {
  syncPageIndicator();
  try {
    if (state?.shareMode?.on) {
      await chrome.action.setBadgeText({ text: 'LIVE' });
      await chrome.action.setBadgeBackgroundColor({ color: '#E24B4A' });
      try { await chrome.action.setBadgeTextColor({ color: '#ffffff' }); } catch {}
      await chrome.action.setTitle({ title: 'Tabosaurus — Share mode on' });
      return;
    }
    const pid  = state?.viewedProjectId || 'inbox';
    const proj = state?.projects?.[pid];
    if (!proj || pid === 'inbox') {
      await chrome.action.setBadgeText({ text: '' });
      await chrome.action.setTitle({ title: 'Tabosaurus' });
      return;
    }
    await chrome.action.setBadgeText({ text: projectAbbrev(proj.name) });
    await chrome.action.setBadgeBackgroundColor({ color: proj.color || '#4aa3e8' });
    try { await chrome.action.setBadgeTextColor({ color: '#ffffff' }); } catch {}
    await chrome.action.setTitle({ title: `Tabosaurus — working in ${proj.name}` });
  } catch {}
}

// page-indicator.js runs in EVERY tab. It used to listen to the full state in
// chrome.storage.local, so each save (any title/favicon/load change, ~every
// 400ms while browsing) cloned the whole state into every renderer — with
// hundreds of tabs that pinned CPU/RAM and kept background tabs awake. It now
// reads only this tiny payload from the session area, written when it changes.
try { chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' }); } catch {}
let lastIndicator = null;
function syncPageIndicator() {
  const pid  = state?.viewedProjectId || 'inbox';
  const proj = state?.projects?.[pid];
  const ind  = { enabled: state?.settings?.pageIndicator !== false, projectId: pid,
                 name: (state?.shareMode?.on && proj?.sensitive) ? null : (proj?.name ?? null),
                 color: proj?.color ?? null };
  const json = JSON.stringify(ind);
  if (json === lastIndicator) return;
  lastIndicator = json;
  chrome.storage.session.set({ tabosaurusIndicator: ind }).catch(() => { lastIndicator = null; });
}

// ─── Project switching (active project = where new tabs route) ────────────────

// Advance the active project through projectOrder. dir: +1 next, -1 prev.
function cycleViewedProject(dir) {
  const order = (state.projectOrder || []).filter(id => state.projects[id]);
  if (order.length < 2) return null;
  const cur = state.viewedProjectId || 'inbox';
  let idx = order.indexOf(cur);
  if (idx < 0) idx = 0;
  const next = order[(idx + dir + order.length) % order.length];
  state.viewedProjectId = next;
  if (state.projects[next]) state.projects[next].lastActiveAt = Date.now();
  return state.projects[next];
}

// Brief "Now in: <project>" toast in the active tab. No-op on restricted pages.
async function showProjectToast(proj) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || isRestrictedUrl(tab.url)) return;
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (name, color) => {
        const id = '__tabosaurus_toast__';
        document.getElementById(id)?.remove();
        const d = document.createElement('div');
        d.id = id;
        d.textContent = 'Now in: ' + name;
        Object.assign(d.style, {
          position: 'fixed', bottom: '22px', left: '50%', transform: 'translateX(-50%)',
          zIndex: '2147483647', background: 'rgba(20,20,24,0.95)', color: '#fff',
          font: '500 13px system-ui,-apple-system,sans-serif', padding: '9px 16px 9px 30px',
          borderRadius: '10px', boxShadow: '0 4px 20px rgba(0,0,0,0.4)',
          borderLeft: '3px solid ' + color, backdropFilter: 'blur(6px)',
          WebkitBackdropFilter: 'blur(6px)', pointerEvents: 'none',
        });
        const dot = document.createElement('span');
        Object.assign(dot.style, {
          position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)',
          width: '8px', height: '8px', borderRadius: '50%', background: color,
        });
        d.appendChild(dot);
        document.documentElement.appendChild(d);
        clearTimeout(window.__tabosaurus_toast_t__);
        window.__tabosaurus_toast_t__ = setTimeout(() => d.remove(), 1400);
      },
      args: [proj.name, proj.color || '#4aa3e8'],
    });
  } catch {}
}

// ─── Sensitive tabs, sensitive window, Share mode ─────────────────────────────

// entry.sensitive is derived: its project is marked, or its URL matches sensitiveUrls.
// When the effective red-favicon marker flips, tell the page's content script
// (it may not have one — errors swallowed).
function refreshSensitive(entry, match = sensitiveMatcher(), markersBefore = state.settings.sensitiveMarkers, hide = spotlightHideMatcher()) {
  entry.spotlightHidden = !!(entry.url && hide(entry.url));   // derived like sensitive; Spotlight skips it
  const before = !!entry.sensitive && !!markersBefore;
  entry.sensitive = !!state.projects[entry.projectId]?.sensitive || !!(entry.url && match(entry.url));
  const now = entry.sensitive && !!state.settings.sensitiveMarkers;
  if (entry.liveTabId != null && now !== before) {
    try {
      Promise.resolve(chrome.tabs.sendMessage(entry.liveTabId, { type: 'tabosaurusMarker', sensitive: now })).catch(() => {});
    } catch {}
  }
}

function recomputeSensitive(markersBefore) {
  const match = sensitiveMatcher(), hide = spotlightHideMatcher();
  for (const e of Object.values(state.tabs)) refreshSensitive(e, match, markersBefore, hide);
}

// Share-mode filter for URLs from outside our entries (history, bookmarks, openUrl).
function sensitiveUrlFilter() {
  const match = sensitiveMatcher();
  const known = new Set(Object.values(state.tabs).filter(e => e.sensitive && e.url).map(e => normUrl(e.url)));
  return url => !!url && (match(url) || known.has(normUrl(url)));
}

const HIDDEN = { ok: false, error: 'hidden-while-sharing' };

async function windowAlive(id) {
  if (id == null) return false;
  try { await chrome.windows.get(id); return true; } catch { return false; }
}

// Routing + curtain work is serialized so concurrent tab events can't create two windows.
let routeChain = Promise.resolve();
function inRouteQueue(fn) {
  const p = routeChain.then(fn);
  routeChain = p.catch(() => {});
  return p;
}

// Hide the sensitive window: curtain tab on top, then minimize. Fails closed on partial errors.
async function hideSensitiveWindow() {
  const id = state.sensitiveWindowId;
  if (!(await windowAlive(id))) return;
  const sm = state.shareMode;
  try {
    if (sm.curtainTabId == null) {
      const [active] = await chrome.tabs.query({ active: true, windowId: id });
      sm.prevActiveTabId = active?.id ?? null;
      const t = await chrome.tabs.create({ windowId: id, url: chrome.runtime.getURL('share/curtain.html'), active: true });
      sm.curtainTabId = t.id;
    } else {
      await chrome.tabs.update(sm.curtainTabId, { active: true });
    }
  } catch (e) { console.warn('[Tabosaurus] curtain failed:', e.message); }
  try { await chrome.windows.update(id, { state: 'minimized' }); } catch {}
}

// Last focused normal window other than the sensitive one: where normal tabs go when they leave it.
let lastWorkWindowId = null;

async function workWindowId() {
  try {
    const w = lastWorkWindowId != null && lastWorkWindowId !== state.sensitiveWindowId
      && await chrome.windows.get(lastWorkWindowId);
    if (w && (w.type ?? 'normal') === 'normal') return w.id;
  } catch {}
  const all = await chrome.windows.getAll({});
  return all.find(w => w.type === 'normal' && w.id !== state.sensitiveWindowId)?.id ?? null;
}

// A normal tab that loads a real page in the sensitive window moves to the work window.
async function routeOut(entry) {
  if (!/^https?:/.test(entry.url || '')) return;   // blank new tabs stay until a URL is typed
  const sharing = state.shareMode.on;
  let follow = false;
  if (!sharing) try { follow = !!(await chrome.tabs.get(entry.liveTabId)).active; } catch {}
  let winId = await workWindowId();
  if (winId != null) {
    await chrome.tabs.move([entry.liveTabId], { windowId: winId, index: -1 });
  } else {
    winId = (await chrome.windows.create({ tabId: entry.liveTabId, focused: follow })).id;
  }
  entry.liveWindowId = winId;
  if (follow) {
    await chrome.tabs.update(entry.liveTabId, { active: true });
    await chrome.windows.update(winId, { focused: true });
  }
}

// Sensitive live tabs move into the dedicated window (created on first use); normal ones move out.
async function routeOne(entry) {
  if (!state.settings.sensitiveWindow || entry.liveTabId == null) return;
  if (!entry.sensitive) {
    if (state.sensitiveWindowId == null || entry.liveWindowId !== state.sensitiveWindowId) return;
    try { await routeOut(entry); schedSave(); }
    catch (e) { console.warn('[Tabosaurus] moving tab out of sensitive window failed:', e.message); }
    return;
  }
  if (state.sensitiveWindowId != null && entry.liveWindowId === state.sensitiveWindowId) return;
  try {
    const sharing = state.shareMode.on;
    let winId = state.sensitiveWindowId;
    if (winId != null && await windowAlive(winId)) {
      await chrome.tabs.move([entry.liveTabId], { windowId: winId, index: -1 });
    } else {
      const w = await chrome.windows.create({ tabId: entry.liveTabId, focused: !sharing });
      winId = w.id;
      state.sensitiveWindowId = winId;
    }
    entry.liveWindowId = winId;
    if (sharing) {
      await hideSensitiveWindow();
    } else {
      await chrome.tabs.update(entry.liveTabId, { active: true });
      await chrome.windows.update(winId, { focused: true });
    }
    schedSave();
  } catch (e) { console.warn('[Tabosaurus] sensitive routing failed:', e.message); }
}

async function sweepNow() {
  for (const e of Object.values(state.tabs)) await routeOne(e);
}
const routeSensitive = entry => inRouteQueue(() => routeOne(entry));
const sweepSensitive = () => inRouteQueue(sweepNow);

async function setShareMode(on) {
  const sm = state.shareMode;
  if (on === sm.on) return;
  sm.on = on;
  try {
    await inRouteQueue(async () => {
      if (on) {
        if (state.settings.sensitiveWindow) await sweepNow();
        await hideSensitiveWindow();
        return;
      }
      const { curtainTabId, prevActiveTabId } = sm;
      sm.curtainTabId = sm.prevActiveTabId = null;
      if (await windowAlive(state.sensitiveWindowId)) {
        try { await chrome.windows.update(state.sensitiveWindowId, { state: 'normal' }); } catch {}
        if (prevActiveTabId != null) try { await chrome.tabs.update(prevActiveTabId, { active: true }); } catch {}
      }
      // Remove every curtain, not just ours: a restart mid-share restores the old one.
      const curtainUrl = chrome.runtime.getURL('share/curtain.html');
      const curtains = (await chrome.tabs.query({})).filter(t => t.url === curtainUrl).map(t => t.id);
      if (curtainTabId != null && !curtains.includes(curtainTabId)) curtains.push(curtainTabId);
      if (curtains.length) try { await chrome.tabs.remove(curtains); } catch {}
    });
  } finally { await commitSave(); }
}

// Startup: validate/adopt the sensitive window, and re-hide it if the browser
// restarted mid-share (tab ids are new, so the old curtain is forgotten).
async function restoreSensitiveWindow() {
  if (!(await windowAlive(state.sensitiveWindowId))) state.sensitiveWindowId = null;
  if (state.sensitiveWindowId == null && state.settings.sensitiveWindow) {
    const wins = await chrome.windows.getAll({ populate: true });
    for (const w of wins) {
      if (w.type !== 'normal' || !Array.isArray(w.tabs)) continue;
      const tracked = w.tabs.map(t => findEntryByLiveId(t.id)).filter(Boolean);
      if (tracked.length && tracked.every(e => e.sensitive)) { state.sensitiveWindowId = w.id; break; }
    }
  }
  if (state.shareMode.on) {
    state.shareMode.curtainTabId = state.shareMode.prevActiveTabId = null;
    await inRouteQueue(hideSensitiveWindow);
  }
  await commitSave();
}

// ─── Tab utilities ────────────────────────────────────────────────────────────

function findEntryByLiveId(liveTabId) {
  for (const t of Object.values(state.tabs)) {
    if (t.liveTabId === liveTabId) return t;
  }
  return null;
}

// ─── URL frequency (the saved-vs-history differentiator) ──────────────────────

// Sites where part of the path is a moving date/period rather than the page's
// identity — e.g. Google Calendar's week view URL changes every week but it's
// the same logical tab. Each entry's `path` regex is matched against the
// pathname and replaced with `replace` so all periods collapse to one key.
// Keep this scoped to known calendar-style views: a date in the path is often
// the actual identity of the page (a blog post, a specific event permalink),
// so don't widen this to a generic "strip any date-shaped segment" rule.
const VOLATILE_PATH_PATTERNS = [
  { host: /^calendar\.google\.com$/, path: /^(\/calendar\/u\/\d+\/r\/(?:day|week|month))\/.*$/, replace: '$1' },
];

function stripVolatilePath(hostname, pathname) {
  for (const { host, path, replace } of VOLATILE_PATH_PATTERNS) {
    if (host.test(hostname) && path.test(pathname)) return pathname.replace(path, replace);
  }
  return pathname;
}

// Normalize so trivial variations (hash, trailing slash, known volatile date
// segments) count as the same page.
function normUrl(u) {
  try {
    const x = new URL(u);
    x.hash = '';
    let p = x.pathname.replace(/\/+$/, '');
    p = stripVolatilePath(x.hostname, p);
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

// Notification signal #1: many web apps encode an unread count in the document
// title — "(3) Inbox", "[5] Slack", or a bullet prefix like "• WhatsApp".
// Returns the parsed count (a bullet with no number counts as 1), else 0.
//
// Bracket discipline: parentheses "(N)" are the near-universal unread convention
// (Gmail "Inbox (728)", Slack "(3)") so we trust them anywhere in the title.
// Square brackets / braces, by contrast, are far more often IDs or sprint numbers
// than unread counts (Jira sprint "ABC [83]", issue keys "[PROJ-12]"), so we only
// trust "[N]" / "{N}" at the very start of the title — where genuine badge counts
// like "[5] Slack" sit — and ignore them mid- or end-title.
function parseUnreadCount(title) {
  if (!title) return 0;
  if (/^\s*[•●∙‧·*]\s/.test(title) || /^\s*[•●∙‧·]/.test(title)) return 1;
  let m = title.match(/[(]\s*(\d{1,4})\+?\s*[)]/);
  if (!m) m = title.match(/^\s*[\[{]\s*(\d{1,4})\+?\s*[\]}]/);
  if (m) {
    const n = parseInt(m[1], 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  return 0;
}

// Recompute the notification fields on a live entry. `audible` is left untouched
// when undefined so callers that only know the title don't clobber it.
function refreshNotification(entry, audible) {
  if (!entry) return;
  entry.unreadCount = parseUnreadCount(entry.title);
  if (audible !== undefined) entry.audible = !!audible;
}

// A closed/saved tab can't be "ringing" — wipe its notification signals.
function clearNotification(entry) {
  if (!entry) return;
  entry.unreadCount = 0;
  entry.audible = false;
}

// Query Chrome for every live tab and refresh notification fields from the
// current title/audible state.  Called before getState so callers (spotlight,
// sidebar) always receive up-to-date counts even after a service-worker restart
// or a title change that happened while the worker was sleeping.
async function refreshAllLiveNotifications() {
  if (!state) return;
  try {
    const liveTabs = await chrome.tabs.query({});
    const byId = new Map(liveTabs.map(t => [t.id, t]));
    let dirty = false;
    for (const entry of Object.values(state.tabs)) {
      if (entry.liveTabId === null) continue;
      const ct = byId.get(entry.liveTabId);
      if (!ct) continue;
      if (ct.title)                entry.title  = ct.title;
      if (ct.favIconUrl)           entry.favIconUrl = ct.favIconUrl;
      const prevCount   = entry.unreadCount;
      const prevAudible = entry.audible;
      refreshNotification(entry, ct.audible);
      if (entry.unreadCount !== prevCount || entry.audible !== prevAudible) dirty = true;
    }
    if (dirty) schedSave();
  } catch { /* non-fatal — stale counts are better than a broken spotlight */ }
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

// A closed entry whose URL matches a newly-discovered live tab is the same
// page coming back, not a new one — reattaching to it (instead of creating a
// second entry) is what keeps an open tab and its saved record as one row
// instead of two. Picks the most recently active match if more than one.
function findReusableEntryByUrl(url, closedByUrl) {
  const k = normUrl(url);
  if (!k) return null;
  let best = null;
  for (const t of closedByUrl ? (closedByUrl.get(k) || []) : Object.values(state.tabs)) {
    if (!closedByUrl && (t.liveTabId !== null || normUrl(t.url) !== k)) continue;
    const at = t.lastActiveAt || t.addedAt || 0;
    if (!best || at > (best.lastActiveAt || best.addedAt || 0)) best = t;
  }
  return best;
}

// A live entry's URL always wins over saved duplicates of the same URL — same
// rule as mergeDuplicates' "keeperIsLive" branch, just applied automatically
// on sync so stale duplicates (e.g. ones left over from before entry-reuse
// existed) disappear on the next reload instead of needing a manual merge.
// Never touches a Chrome tab: everything deleted here is already closed.
function absorbDuplicateEntries(liveEntry, closedByUrl) {
  const k = normUrl(liveEntry.url);
  if (!k) return;
  if (closedByUrl) {
    for (const t of closedByUrl.get(k) || []) if (t.id !== liveEntry.id) delete state.tabs[t.id];
    closedByUrl.delete(k);
    return;
  }
  for (const t of Object.values(state.tabs)) {
    if (t.id === liveEntry.id || t.liveTabId !== null) continue;
    if (normUrl(t.url) !== k) continue;
    delete state.tabs[t.id];
  }
}

// Two tabs opened on the same URL at once (e.g. two windows) each get their
// own entry, since the create-time reuse-by-url guard only matches an
// already-closed entry. When the second of them closes, both are now closed
// duplicates — collapse them here instead of waiting on a manual merge.
function dedupeClosedEntry(entry) {
  const k = normUrl(entry.url);
  if (!k) return;
  const dupes = [entry];
  for (const t of Object.values(state.tabs)) {
    if (t.id === entry.id || t.liveTabId !== null) continue;
    if (normUrl(t.url) === k) dupes.push(t);
  }
  if (dupes.length <= 1) return;
  dupes.sort((a, b) => (b.lastActiveAt ?? b.addedAt) - (a.lastActiveAt ?? a.addedAt));
  for (let i = 1; i < dupes.length; i++) delete state.tabs[dupes[i].id];
}

// normUrl → closed entries (state order), so sync can match by URL in O(1).
function indexClosedByUrl() {
  const idx = new Map();
  for (const t of Object.values(state.tabs)) {
    if (t.liveTabId !== null) continue;
    const k = normUrl(t.url);
    if (!k) continue;
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k).push(t);
  }
  return idx;
}

function createTabEntry({ url, title, favIconUrl, liveTabId, liveWindowId, projectId, closedByUrl }) {
  const reused = findReusableEntryByUrl(url, closedByUrl);
  if (reused) {
    if (closedByUrl) {
      const list = closedByUrl.get(normUrl(url));
      list.splice(list.indexOf(reused), 1);
    }
    reused.liveTabId    = liveTabId    ?? null;
    reused.liveWindowId = liveWindowId ?? null;
    if (title)      reused.title      = title;
    if (favIconUrl) reused.favIconUrl = favIconUrl;
    const c = tabColors(reused.url, reused.title);
    reused.letter = c.letter; reused.cb = c.cb; reused.cf = c.cf;
    recordOpen(reused, url);
    refreshNotification(reused, false);
    refreshSensitive(reused);
    return reused.id;
  }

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
    unreadCount:   parseUnreadCount(title),
    audible:       false,
  };
  recordOpen(state.tabs[id], url);
  refreshSensitive(state.tabs[id]);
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
      clearNotification(entry);
    }
  }

  // Indexes built once so the loop below is linear, not a scan per tab
  const byLiveId = new Map();
  for (const e of Object.values(state.tabs)) {
    if (e.liveTabId !== null && !byLiveId.has(e.liveTabId)) byLiveId.set(e.liveTabId, e);
  }
  const closedByUrl = indexClosedByUrl();

  // Register tabs we don't know about yet
  for (const ct of chromeTabs) {
    if (isExtensionUrl(ct.url)) continue;
    const existing = byLiveId.get(ct.id);
    if (!existing) {
      createTabEntry({
        url: ct.url, title: ct.title, favIconUrl: ct.favIconUrl,
        liveTabId: ct.id, liveWindowId: ct.windowId,
        projectId: 'inbox', closedByUrl,
      });
    } else {
      existing.liveWindowId = ct.windowId;
      if (ct.title)      existing.title      = ct.title;
      if (ct.url)      { existing.url = ct.url; recordOpen(existing, ct.url); }
      if (ct.favIconUrl) existing.favIconUrl = ct.favIconUrl;
      const c = tabColors(existing.url, existing.title);
      existing.letter = c.letter; existing.cb = c.cb; existing.cf = c.cf;
      refreshNotification(existing, ct.audible);
      absorbDuplicateEntries(existing, closedByUrl);
    }
  }
  recomputeSensitive();
  schedSave();
}

// ─── Chrome tab event listeners ───────────────────────────────────────────────
// Defensive try-catch: on a very first install (or service-worker restart race)
// chrome.tabs may briefly be undefined. Wrapping here prevents the worker from
// crashing; it re-registers cleanly on the next wake cycle.
try {

chrome.tabs.onCreated.addListener(tab => {
  if (!state) return;
  // Chrome.tabs.create / a middle-clicked link fires onCreated with tab.url
  // still "" — the destination lives in pendingUrl until navigation commits.
  // Checking url alone meant every organically-opened tab looked like an
  // extension/chrome-internal page and never got its load timer started.
  if (isExtensionUrl(tab.pendingUrl || tab.url)) return;
  if (findEntryByLiveId(tab.id)) return;
  // A tab opened from another tab (e.g. middle-click, target=_blank) joins the
  // opener's project when that opener is tracked — otherwise fall back to the
  // normal routing rule.
  const openerEntry = state.settings.inheritOpenerProject && tab.openerTabId != null
    ? findEntryByLiveId(tab.openerTabId)
    : null;
  const projectId = openerEntry
    ? openerEntry.projectId
    : state.settings.routingMode === 'project'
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

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!state) return;
  const entry = findEntryByLiveId(tabId);
  // Start a load timer for any navigation we aren't already timing — most tabs
  // start on chrome://newtab and only get a real URL here, never in onCreated.
  // A restore timer parked by a lazy discard (startAt null) starts now, so the
  // idle time before the user activates the tab isn't counted as load time.
  if (changeInfo.status === 'loading' && !isExtensionUrl(tab.url)) {
    const pending = pendingLoads.get(tabId);
    if (!pending) pendingLoads.set(tabId, { entryId: entry?.id ?? null, startAt: Date.now(), isRestore: false });
    else if (pending.startAt === null) pending.startAt = Date.now();
  }
  if (!entry) {
    // Tab we don't know (opened before extension installed, or navigated to new page)
    if (changeInfo.status === 'complete' && !isExtensionUrl(tab.url)) {
      const entryId = createTabEntry({
        url: tab.url, title: tab.title, favIconUrl: tab.favIconUrl,
        liveTabId: tab.id, liveWindowId: tab.windowId, projectId: 'inbox',
      });
      // Record initial load for tabs we discover mid-load (no onCreated start time)
      const pending = pendingLoads.get(tabId);
      if (pending && pending.startAt !== null) {
        const e = state.tabs[entryId];
        if (e && e.firstLoadMs === null) e.firstLoadMs = Date.now() - pending.startAt;
        pendingLoads.delete(tabId);
      }
      schedSave();
      await routeSensitive(state.tabs[entryId]);
    }
    return;
  }
  const before = JSON.stringify(entry);
  let dirty = false; // the timing block may touch a different entry than `entry`
  // Record load completion timing
  if (changeInfo.status === 'complete') {
    const pending = pendingLoads.get(tabId);
    if (pending && pending.startAt !== null) {
      const ms = Date.now() - pending.startAt;
      const e = state.tabs[pending.entryId] ?? entry;
      if (e) {
        if (pending.isRestore) {
          dirty = true;
          const prev  = e.restoreLoadMs ?? ms;
          const count = e.restoreCount  || 0;
          e.restoreLoadMs = Math.round((prev * count + ms) / (count + 1));
          e.restoreCount  = count + 1;
          e.lastRestoreAt = Date.now();
        } else {
          if (e.firstLoadMs === null) { e.firstLoadMs = ms; dirty = true; }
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
  refreshNotification(entry, tab.audible);
  if (changeInfo.url) refreshSensitive(entry);
  if (dirty || JSON.stringify(entry) !== before) schedSave();
  if (changeInfo.url) await routeSensitive(entry);
});

chrome.tabs.onRemoved.addListener(tabId => {
  if (!state) return;
  const entry = findEntryByLiveId(tabId);
  if (!entry) return;            // already detached by an explicit close flow → leave it
  entry.liveTabId    = null;
  entry.liveWindowId = null;
  clearNotification(entry);
  pendingLoads.delete(tabId);

  // Differentiator: keep tabs the user signalled intent for or keeps returning
  // to; discard one-off browsing immediately so the Inbox doesn't fill with
  // history/duplicates.
  if (isKeepWorthy(entry)) {
    entry.kept = true;
    dedupeClosedEntry(entry);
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
  if (entry) {
    entry.lastActiveAt = Date.now();
    clearNotification(entry);
    schedSave();
  }
});

} catch (e) {
  console.warn('[Tabosaurus] tab listener registration deferred (service worker init race):', e.message);
}

// ─── Keyboard commands ────────────────────────────────────────────────────────

chrome.commands.onCommand.addListener(async cmd => {
  if (!state) await loadState();
  if (cmd === 'open-spotlight') await openSpotlight();
  if (cmd === 'open-dashboard') await openDashboard();
  if (cmd === 'toggle-share-mode') await setShareMode(!state.shareMode.on);
  if (cmd === 'cycle-project-next' || cmd === 'cycle-project-prev') {
    const proj = cycleViewedProject(cmd === 'cycle-project-next' ? 1 : -1);
    if (proj) {
      await commitSave();        // persist + refresh sidebar/dashboard + badge
      await updateActionBadge(); // immediate, no debounce
      await showProjectToast(proj);
    }
  }
});

// Share mode guard: if the hidden window gets focus (e.g. via Chrome's Window
// menu) while sharing, push it back down. Lazy-loads state so it fails closed.
chrome.windows.onFocusChanged.addListener(async winId => {
  if (!state) await loadState();
  if (winId != null && winId !== chrome.windows.WINDOW_ID_NONE && winId !== state.sensitiveWindowId) lastWorkWindowId = winId;
  if (state.shareMode.on && winId != null && winId === state.sensitiveWindowId) {
    try { await chrome.windows.update(winId, { state: 'minimized' }); } catch {}
  }
});

chrome.windows.onRemoved.addListener(async winId => {
  if (!state) await loadState();
  if (winId === state.sensitiveWindowId) {
    state.sensitiveWindowId = null;
    state.shareMode.curtainTabId = state.shareMode.prevActiveTabId = null;
    schedSave();
  }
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
        // host.js mounts the extension-page iframe (spotlight/frame.html) that holds rank.js + overlay.js.
        files:  ['spotlight/host.js'],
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

async function openDashboard(view) {
  const url = chrome.runtime.getURL('dashboard/dashboard.html') + (view ? `#${view}` : '');
  if (dashboardTabId !== null) {
    try {
      const tab = await chrome.tabs.get(dashboardTabId);
      await chrome.tabs.update(dashboardTabId, view ? { active: true, url } : { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
      return;
    } catch { dashboardTabId = null; }
  }
  const tab = await chrome.tabs.create({ url });
  dashboardTabId = tab.id;
  const cleanup = tId => { if (tId === dashboardTabId) { dashboardTabId = null; chrome.tabs.onRemoved.removeListener(cleanup); } };
  chrome.tabs.onRemoved.addListener(cleanup);
}

// ─── Message handler ──────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Content scripts (web pages' isolated worlds) may only open Spotlight and read their marker.
  // Scheme, not full origin: the Spotlight frame may load under a use_dynamic_url id. Other
  // extensions can't reach onMessage, and content scripts never run on extension pages.
  const fromExtensionPage = typeof sender?.url === 'string' && sender.url.startsWith('chrome-extension://');
  if (!fromExtensionPage && !['openSpotlight', 'getTabMarker'].includes(msg?.type)) {
    sendResponse({ ok: false, error: 'forbidden' });
    return false;
  }
  (async () => {
    if (!state) await loadState();

    switch (msg.type) {

      // ── Read ──────────────────────────────────────────────────────────────
      case 'getState':
        await refreshAllLiveNotifications();
        // currentProjectId: the project of the tab asking (spotlight overlay's
        // host page), else the active project. Spotlight ranks it first.
        const hostEntry = findEntryByLiveId(sender.tab?.id);
        sendResponse({
          ok: true, state,
          currentTabEntryId: hostEntry?.id ?? null,
          currentProjectId: hostEntry?.projectId ?? state.viewedProjectId,
        });
        break;

      // ── Navigation ────────────────────────────────────────────────────────
      case 'openSpotlight':
        await openSpotlight();
        sendResponse({ ok: true });
        break;

      case 'openUrl': {
        if (state.shareMode.on && sensitiveUrlFilter()(msg.url)) { sendResponse(HIDDEN); break; }
        if (!isOpenableUrl(msg.url)) { sendResponse({ ok: false, error: 'Blocked URL' }); break; }
        await chrome.tabs.create({ url: msg.url });
        sendResponse({ ok: true });
        break;
      }

      // Dry run for the rule editor: how many tabs each rule (and all enabled rules) match right now.
      // `rules` is the editor's draft; falls back to the saved list. Merge-close also sees untracked open tabs.
      case 'countRuleMatches': {
        const key = ['mergeCloseUrls', 'spotlightHideUrls'].includes(msg.key) ? msg.key : 'sensitiveUrls';
        const rules = (Array.isArray(msg.rules) ? msg.rules : state.settings[key] || []).map(toRule);
        const pool = Object.values(state.tabs).filter(e => e.url).map(e => ({ url: e.url, title: e.title || e.url }));
        if (key === 'mergeCloseUrls') {
          for (const t of await untrackedMergeCloseTabs(() => true)) pool.push({ url: t.url || t.pendingUrl, title: t.title || t.url || t.pendingUrl });
        }
        const tests = rules.map(r => (r && typeof r.value === 'string' && r.value.trim() && RULE_TYPES.includes(r.type)) ? ruleTest({ ...r, value: r.value.trim() }) : null);
        const out = tests.map(t => {
          const hits = t ? pool.filter(p => t(p.url)) : [];
          return { count: hits.length, titles: hits.slice(0, 5).map(p => p.title) };
        });
        const live = rules.map((r, i) => (r && r.enabled !== false) ? tests[i] : null).filter(Boolean);
        sendResponse({ ok: true, rules: out, total: pool.filter(p => live.some(t => t(p.url))).length });
        break;
      }

      case 'getDuplicateCount': {
        const matches = mergeCloseMatcher();
        const { toDelete } = planMerge(matches);
        const closeMatched = (await untrackedMergeCloseTabs(matches)).length;
        const dupUrls = new Set(toDelete.filter(id => !matches(state.tabs[id].url)).map(id => normUrl(state.tabs[id].url))).size;
        sendResponse({ ok: true, dupUrls, extraTabs: toDelete.length + closeMatched, closeIds: toDelete });
        break;
      }

      case 'mergeDuplicates': {
        const matches = mergeCloseMatcher();
        const { liveToClose, toDelete } = planMerge(matches);
        const untracked = (await untrackedMergeCloseTabs(matches)).map(t => t.id);
        liveToClose.push(...untracked);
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
        sendResponse({ ok: true, merged: toDelete.length + untracked.length });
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
        const hideUrl = state.shareMode.on ? sensitiveUrlFilter() : null;
        const enriched = results.filter(item => !hideUrl?.(item.url)).map(item => {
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
        const hideUrl2 = state.shareMode.on ? sensitiveUrlFilter() : null;
        const leaves = results.filter(b => b.url && !hideUrl2?.(b.url));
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
        await openDashboard(msg.view);
        sendResponse({ ok: true });
        break;

      // ── Project CRUD ──────────────────────────────────────────────────────
      case 'createProject': {
        const { name, color } = msg;
        const id = uid();
        const colorIdx = state.projectOrder.filter(p => p !== 'inbox').length % PROJECT_COLORS.length;
        state.projects[id] = {
          id, name: name.trim(),
          color: isColor(color) ? color : PROJECT_COLORS[colorIdx],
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
        if (!isColor(color)) { sendResponse({ ok: false, error: 'Invalid color' }); break; }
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
          refreshSensitive(state.tabs[tabEntryId]);
          await routeSensitive(state.tabs[tabEntryId]);
          await commitSave();
        }
        sendResponse({ ok: true });
        break;
      }

      case 'assignTabs': {
        const { tabEntryIds, toProjectId } = msg;
        for (const id of tabEntryIds) {
          if (state.tabs[id]) { state.tabs[id].projectId = toProjectId; refreshSensitive(state.tabs[id]); }
        }
        for (const id of tabEntryIds) if (state.tabs[id]) await routeSensitive(state.tabs[id]);
        await commitSave();
        sendResponse({ ok: true });
        break;
      }

      case 'setProjectSensitive': {
        const proj = state.projects[msg.projectId];
        if (!proj) { sendResponse({ ok: false, error: 'Project not found' }); break; }
        if (msg.sensitive) proj.sensitive = true; else delete proj.sensitive;
        recomputeSensitive();
        if (state.settings.sensitiveWindow) await sweepSensitive();
        await commitSave();
        sendResponse({ ok: true });
        break;
      }

      case 'toggleSensitiveSite': {
        let u = null;
        try { u = new URL(msg.url ?? sender.tab?.url); } catch {}
        if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:')) {
          sendResponse({ ok: false, error: 'Only http(s) pages can be marked sensitive' });
          break;
        }
        const host = u.hostname.toLowerCase();
        const legacy = `^https?://${u.host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`;   // pre-rules pattern
        const list = state.settings.sensitiveUrls || [];
        const isThis = r => (r.type === 'domain' && r.value === host) || (r.type === 'regex' && r.value === legacy);
        const added = !list.some(isThis);
        state.settings.sensitiveUrls = added ? [...list, { type: 'domain', value: host, enabled: true }] : list.filter(r => !isThis(r));
        recomputeSensitive();
        if (state.settings.sensitiveWindow) await sweepSensitive();
        await commitSave();
        sendResponse({ ok: true, added, pattern: host });
        break;
      }

      case 'setShareMode':
        await setShareMode(!!msg.on);
        sendResponse({ ok: true, on: state.shareMode.on });
        break;

      case 'getTabMarker': {
        const e = findEntryByLiveId(sender.tab?.id);
        sendResponse({ ok: true, sensitive: !!(e?.sensitive && state.settings.sensitiveMarkers) });
        break;
      }

      // ── Tab focus/open ────────────────────────────────────────────────────
      case 'focusTab': {
        const { tabEntryId } = msg;
        const entry = state.tabs[tabEntryId];
        if (!entry) { sendResponse({ ok: false, error: 'Entry not found' }); break; }
        if (state.shareMode.on && entry.sensitive) { sendResponse(HIDDEN); break; }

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
        if (!isOpenableUrl(entry.url)) { sendResponse({ ok: false, error: 'Blocked URL' }); break; }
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
          clearNotification(entry);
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
            clearNotification(state.tabs[id]);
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
        const entries = tabEntryIds.map(id => state.tabs[id]).filter(t => t && isOpenableUrl(t.url)).slice(0, 6);
        if (entries.length < 2) { sendResponse({ ok: false, error: 'Need ≥ 2 tabs' }); break; }
        const half = Math.round(1920 / 2);
        const h    = 1080 - 90;
        const mid  = Math.ceil(entries.length / 2);
        await chrome.windows.create({ url: entries.slice(0, mid).map(t => t.url),   left: 0,    top: 0, width: half, height: h });
        await chrome.windows.create({ url: entries.slice(mid).map(t => t.url),      left: half, top: 0, width: half, height: h });
        sendResponse({ ok: true });
        break;
      }

      // Snap the sender's tab to the left half of the screen and open the same
      // URL in a new window on the right half. Screen width is estimated from
      // the window's current bounds (accurate when the window is maximised).
      case 'splitCurrentTab': {
        const tab = sender.tab;
        if (!tab) { sendResponse({ ok: false, error: 'No sender tab' }); break; }
        const win     = await chrome.windows.get(tab.windowId);
        const screenW = win.left + win.width;
        const half    = Math.round(screenW / 2);
        await chrome.windows.update(tab.windowId, { left: 0, top: win.top, width: half, height: win.height });
        await chrome.windows.create({ url: tab.url, left: half, top: win.top, width: screenW - half, height: win.height });
        sendResponse({ ok: true });
        break;
      }

      // Merge the selected windows into a single window. Explicit, user-invoked
      // (the manager never reorganizes windows on its own). The caller passes the
      // set of windows to merge (the dashboard derives these from the tabs the
      // user has multi-selected). Windows not listed are left untouched. When
      // `windowIds` is omitted entirely, every normal window is merged.
      case 'mergeWindows': {
        const wins = await chrome.windows.getAll({ populate: true });
        let normals = wins.filter(w => w.type === 'normal' && Array.isArray(w.tabs));

        const requested = Array.isArray(msg.windowIds) ? msg.windowIds.filter(id => id != null) : null;
        if (requested) {
          const set = new Set(requested);
          normals = normals.filter(w => set.has(w.id));
        }
        if (normals.length <= 1) {
          sendResponse({ ok: true, merged: 0, windows: normals.length });
          break;
        }
        // Target = the selected window with the most tabs, so we move the fewest.
        // The sensitive window is never the target, and only its tracked
        // non-sensitive tabs may leave it (sensitive tabs, curtain, untracked stay).
        const sw = state.sensitiveWindowId;
        const candidates = normals.filter(w => sw == null || w.id !== sw);
        let target = candidates[0];
        for (const w of candidates) if (w.tabs.length > target.tabs.length) target = w;

        const toMove = [];
        for (const w of normals) {
          if (w.id === target.id) continue;
          for (const t of w.tabs) {   // preserves per-window order
            if (sw != null && w.id === sw) {
              const e = findEntryByLiveId(t.id);
              if (!e || e.sensitive) continue;
            }
            toMove.push(t.id);
          }
        }
        if (toMove.length) {
          try { await chrome.tabs.move(toMove, { windowId: target.id, index: -1 }); } catch (e) {
            console.warn('[Tabosaurus] mergeWindows move failed:', e.message);
          }
          for (const id of toMove) {
            const entry = findEntryByLiveId(id);
            if (entry) entry.liveWindowId = target.id;
          }
          if (state.settings.sensitiveWindow) await sweepSensitive();   // sensitive tabs that rode along go back
          try { await chrome.windows.update(target.id, { focused: true }); } catch {}
          schedSave();
        }
        sendResponse({ ok: true, merged: toMove.length, windowId: target.id, windows: normals.length });
        break;
      }

      // Reorder each window's tabs to follow `order` (tab entry ids, as sorted
      // by the /order panel). Pinned tabs stay first; tabs missing from `order`
      // go last; ties keep their current order. Tabs never change windows.
      // Explicit, user-invoked (/order in Spotlight).
      case 'orderTabs': {
        const rank = new Map((Array.isArray(msg.order) ? msg.order : []).map((id, i) => [id, i]));
        const wins = await chrome.windows.getAll({ populate: true });
        let ordered = 0;
        for (const w of wins) {
          if (w.type !== 'normal' || !Array.isArray(w.tabs) || w.tabs.length < 2) continue;
          const keyOf = t => [t.pinned ? 0 : 1, rank.get(findEntryByLiveId(t.id)?.id) ?? Infinity];
          const sorted = w.tabs.map((t, i) => ({ t, i, k: keyOf(t) })).sort((a, b) =>
            a.k[0] - b.k[0] || (a.k[1] === b.k[1] ? 0 : a.k[1] < b.k[1] ? -1 : 1) || a.i - b.i
          ).map(x => x.t.id);
          if (sorted.every((id, i) => id === w.tabs[i].id)) continue;
          try { await chrome.tabs.move(sorted, { windowId: w.id, index: 0 }); ordered++; } catch (e) {
            console.warn('[Tabosaurus] orderTabs move failed:', e.message);
          }
        }
        sendResponse({ ok: true, windows: ordered });
        break;
      }

      // ── Project restore ───────────────────────────────────────────────────
      case 'restoreProject': {
        const { projectId } = msg;
        if (state.shareMode.on && (state.projects[projectId]?.sensitive ||
            Object.values(state.tabs).some(t => t.projectId === projectId && t.sensitive))) {
          sendResponse(HIDDEN);
          break;
        }
        const projectTabs  = Object.values(state.tabs).filter(t => t.projectId === projectId && t.liveTabId === null && isOpenableUrl(t.url));
        if (!projectTabs.length) { sendResponse({ ok: true, note: 'No closed tabs to restore' }); break; }

        const restoreStart = Date.now();
        const layout = state.windowLayouts[projectId];
        if (layout?.windows?.length && state.settings.restoreWindowLayout) {
          for (const win of layout.windows) {
            const ids  = win.tabIds.filter(id => state.tabs[id]?.url && isOpenableUrl(state.tabs[id].url));
            const urls = ids.map(id => state.tabs[id].url);
            if (!urls.length) continue;
            const bounds = state.settings.restoreWindowBounds && win.bounds ? win.bounds : {};
            const newWin = await chrome.windows.create({ url: urls, ...bounds });
            newWin.tabs?.forEach((ct, i) => {
              const entryId = ids[i];
              if (state.tabs[entryId]) {
                state.tabs[entryId].liveTabId    = ct.id;
                state.tabs[entryId].liveWindowId = newWin.id;
                pendingLoads.set(ct.id, { entryId, startAt: restoreStart, isRestore: true });
              }
            });
            // windows.create({url: [...]}) loads every tab at once — the first
            // (focused) tab aside, that's a pile of live renderers Memory Saver
            // never gets a chance to touch. Discard the rest immediately so
            // Chrome lazily reloads them on focus, same as its own session
            // restore.
            if (state.settings.lazyRestore) {
              for (const ct of newWin.tabs?.slice(1) ?? []) {
                try {
                  await chrome.tabs.discard(ct.id);
                  const p = pendingLoads.get(ct.id);
                  if (p) p.startAt = null;   // re-armed on the 'loading' after activation
                } catch {}
              }
            }
          }
        } else if (state.settings.lazyRestore) {
          const first = projectTabs[0];
          const ct    = await chrome.tabs.create({ url: first.url });
          first.liveTabId    = ct.id;
          first.liveWindowId = ct.windowId;
          pendingLoads.set(ct.id, { entryId: first.id, startAt: restoreStart, isRestore: true });
        } else {
          const urls   = projectTabs.map(t => t.url).slice(0, 50);
          const newWin = await chrome.windows.create({ url: urls });
          newWin.tabs?.forEach((ct, i) => {
            if (projectTabs[i]) {
              projectTabs[i].liveTabId    = ct.id;
              projectTabs[i].liveWindowId = newWin.id;
              pendingLoads.set(ct.id, { entryId: projectTabs[i].id, startAt: restoreStart, isRestore: true });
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
          clearNotification(entry);
        }
        await commitSave();

        // Close all non-extension tabs
        const toClose = allChromeTabs.filter(t => !isExtensionUrl(t.url)).map(t => t.id);
        if (toClose.length) try { await chrome.tabs.remove(toClose); } catch {}
        sendResponse({ ok: true });
        break;
      }

      // ── Park one project (close just its tabs, keep entries) ─────────────
      case 'parkProject': {
        const { projectId } = msg;
        const allChromeTabs = await chrome.tabs.query({});

        // Group this project's live tabs by window — same snapshot shape as
        // closeSafely, just scoped to one project instead of every project.
        const winMap = {};
        for (const ct of allChromeTabs) {
          if (isExtensionUrl(ct.url)) continue;
          const entry = findEntryByLiveId(ct.id);
          if (!entry || entry.projectId !== projectId) continue;
          (winMap[ct.windowId] = winMap[ct.windowId] || []).push(entry.id);
        }

        const windows = [];
        const toClose = [];
        for (const [winId, tabIds] of Object.entries(winMap)) {
          let bounds = null;
          try {
            const w = await chrome.windows.get(parseInt(winId));
            bounds = { left: w.left, top: w.top, width: w.width, height: w.height };
          } catch {}
          windows.push({ tabIds, bounds });
          // Detach entries BEFORE closing so onRemoved's history-vs-saved prune
          // can't discard them — parking always keeps entries, even Inbox ones.
          for (const tid of tabIds) {
            const entry = state.tabs[tid];
            if (!entry) continue;
            if (entry.liveTabId != null) toClose.push(entry.liveTabId);
            entry.liveTabId    = null;
            entry.liveWindowId = null;
            clearNotification(entry);
          }
        }
        state.windowLayouts[projectId] = { windows };
        await commitSave();

        if (toClose.length) try { await chrome.tabs.remove(toClose); } catch {}
        sendResponse({ ok: true });
        break;
      }

      // ── Settings ──────────────────────────────────────────────────────────
      case 'updateSettings': {
        const incoming = normalizeSettings({ ...msg.settings });
        const was = state.settings;
        state.settings = { ...state.settings, ...incoming };
        const now = state.settings;
        const urlsChanged = JSON.stringify(was.sensitiveUrls) !== JSON.stringify(now.sensitiveUrls);
        const hideChanged = JSON.stringify(was.spotlightHideUrls) !== JSON.stringify(now.spotlightHideUrls);
        if (urlsChanged || hideChanged || was.sensitiveMarkers !== now.sensitiveMarkers) recomputeSensitive(was.sensitiveMarkers);
        if (now.sensitiveWindow && (!was.sensitiveWindow || urlsChanged)) await sweepSensitive();
        await commitSave();
        sendResponse({ ok: true });
        break;
      }

      case 'getStarPrompt':
        sendResponse({ ok: true, show: starPromptDue(), merged: state.stats?.totalMerged || 0, projects: state.projectOrder.length - 1 });
        break;

      case 'answerStarPrompt': {   // 'star' | 'never' end it; 'later' snoozes once, a second 'later' ends it
        const sp = starState();
        if (msg.answer === 'later' && !sp.snoozedUntil) sp.snoozedUntil = Date.now() + STAR_SNOOZE_MS;
        else sp.done = true;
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
        updateActionBadge(); // reflect the new active project on the icon immediately
        sendResponse({ ok: true });
        break;
      }

      // ── Tab pinning ───────────────────────────────────────────────────────
      case 'pinTab': {
        const { tabEntryId } = msg;
        if (state.tabs[tabEntryId]) {
          state.tabs[tabEntryId].pinned = true;
          await commitSave();
        }
        sendResponse({ ok: true });
        break;
      }

      case 'unpinTab': {
        const { tabEntryId } = msg;
        if (state.tabs[tabEntryId]) {
          state.tabs[tabEntryId].pinned = false;
          await commitSave();
        }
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
  await restoreSensitiveWindow();
  await disableSidePanelClick();
  await updateActionBadge();
  console.log(`[Tabosaurus] ${reason === 'install' ? 'Installed' : 'Updated'}. ${Object.keys(state.tabs).length} tabs tracked.`);
});

chrome.runtime.onStartup.addListener(async () => {
  await loadState();
  await syncLiveTabs();
  await restoreSensitiveWindow();
  await disableSidePanelClick();
  await updateActionBadge();
  console.log(`[Tabosaurus] Started. ${Object.keys(state.tabs).length} tab entries loaded.`);
});

// Self-init in case the service worker wakes without going through the above
(async () => {
  if (!state) await loadState();
  await updateActionBadge();
})();
