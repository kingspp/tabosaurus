// spotlight.js — Tabosaurus Spotlight Search (popup fallback)
'use strict';

// ─── State ────────────────────────────────────────────────────────────────────

let tabosaurusState       = null;
let currentProjectId      = null;
let currentTabEntryId = null;
let query           = '';
let selIdx          = 0;
let historyDebounce = null;
let mouseHasMoved   = false;
let pickerMode      = false;  // true while the "Switch project" picker is open
let listFocusMode   = false;  // Tab was pressed — number shortcuts work even with a typed query

const COMMANDS = [
  { glyph: '⇄',  label: 'Switch project',           kbd: '⌥⇧.',  action: 'switchProject'  },
  { glyph: '❏',  label: 'Open side by side',        kbd: '',      action: 'sideBySide'     },
  { glyph: '+',  label: 'New project',               kbd: '',      action: 'newProject'     },
  { glyph: '▦',  label: 'Open dashboard',            kbd: '⌥⇧D',  action: 'openDashboard'  },
  { glyph: '◔',  label: '/stat — Open statistics',   kbd: '',      action: 'openStats'      },
  { glyph: '⧉',  label: 'Merge duplicate tabs',      kbd: '',      action: 'mergeDuplicates' },
  { glyph: '⏻',  label: 'Close everything safely',  kbd: '',      action: 'closeSafely'    },
  { glyph: '⚿',  label: 'Mark this site sensitive',  kbd: '',      action: 'toggleSensitiveSite' },
  { glyph: '◉',  label: 'Start Share mode',          kbd: '',      action: 'toggleShareMode'     },
];
// Share-mode label depends on live state, so resolve it at render time.
const shareLabel = c => c.action === 'toggleShareMode' && tabosaurusState?.shareMode?.on
  ? { ...c, label: 'Stop Share mode' } : c;

// ─── Theme ────────────────────────────────────────────────────────────────────

function applyTheme(settings) {
  const theme = settings?.theme || 'system';
  document.documentElement.setAttribute('data-theme', theme);
}

// ─── Init ─────────────────────────────────────────────────────────────────────

async function init() {
  try {
    const resp = await chrome.runtime.sendMessage({ type: 'getState' });
    tabosaurusState = resp.state;
    currentProjectId = resp.currentProjectId ?? null;
    currentTabEntryId = resp.currentTabEntryId ?? null;
  } catch (e) {
    tabosaurusState = { projects: {}, projectOrder: [], tabs: {}, settings: {} };
  }

  applyTheme(tabosaurusState?.settings);
  updateResults();

  const input = document.getElementById('query');
  input.focus();
  input.addEventListener('input', () => {
    listFocusMode = false; // typing again means number shortcuts need Tab again
    query  = input.value;
    selIdx = 0;
    updateResults();
  });

  input.addEventListener('keydown', handleKey);

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') window.close();
  });

  document.addEventListener('mousemove', () => { mouseHasMoved = true; }, { once: true });

  document.addEventListener('mousedown', e => {
    if (!document.getElementById('spotlight').contains(e.target)) window.close();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.tabosaurusState) {
      tabosaurusState = changes.tabosaurusState.newValue;
      applyTheme(tabosaurusState?.settings);
      updateResults();
    }
  });
}

// ─── Navigation helpers ───────────────────────────────────────────────────────

function navRows() {
  return [...document.querySelectorAll('.nav-row')];
}

// Number shortcuts skip the "Needs attention" section and are only live
// (bare 1-5, no modifier) when the search box is empty, or once the user
// has pressed Tab to opt into list-focus mode despite a typed query.
function numberEligibleRows() {
  return navRows().filter(row => !row.closest('#notif-section'));
}

function numbersActive() {
  return !!tabosaurusState?.settings?.numberedTabShortcuts && (!query.trim() || listFocusMode);
}

function renderNumberBadges() {
  const eligible = numberEligibleRows();
  const active   = numbersActive();
  eligible.forEach((row, i) => {
    let badge = row.querySelector('.nav-num');
    if (active && i < 5) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'nav-num';
        row.prepend(badge);
      }
      badge.textContent = i + 1;
    } else if (badge) {
      badge.remove();
    }
  });
}

function highlightSel() {
  const rows = navRows();
  selIdx = Math.min(selIdx, Math.max(0, rows.length - 1));
  rows.forEach((r, i) => r.classList.toggle('selected', i === selIdx));
  renderNumberBadges();
}

function scrollSelIntoView() {
  document.querySelector('.nav-row.selected')?.scrollIntoView({ block: 'nearest' });
}

// The results list has a visible scrollbar, so the user can scroll it with
// the mouse wheel/trackpad without touching selIdx. If that leaves the
// selected row outside the current view, arrow-key nav must not move
// relative to that stale index — it'd jump the list to wherever that row
// happens to be. Re-anchor selIdx to a row that's actually visible first.
function reanchorSelToView() {
  const wrap = document.getElementById('results-wrap');
  const sel  = navRows()[selIdx];
  if (!wrap || !sel) return;
  const wrapRect = wrap.getBoundingClientRect();
  const selRect  = sel.getBoundingClientRect();
  if (selRect.bottom > wrapRect.top && selRect.top < wrapRect.bottom) return; // already visible
  const visibleIdx = navRows().findIndex(row => {
    const r = row.getBoundingClientRect();
    return r.bottom > wrapRect.top && r.top < wrapRect.bottom;
  });
  if (visibleIdx !== -1) selIdx = visibleIdx;
}

// ─── Tab results ──────────────────────────────────────────────────────────────

// Ranking lives in the pure, DOM-free TabosaurusRank module (rank.js, loaded as
// a classic <script> before this one) so it can be unit-tested and benchmarked
// headlessly. These thin wrappers pass in the current state/query.
function getPinnedTabs() {
  return TabosaurusRank.getPinnedTabs(tabosaurusState);
}

function getTabResults() {
  return TabosaurusRank.getTabResults(tabosaurusState, query, currentProjectId, currentTabEntryId);
}

function projectName(pid) { return TabosaurusRank.projectName(tabosaurusState, pid); }

function makeFaviconEl(favIconUrl, letter, cb, cf) {
  const wrap = document.createElement('div');
  wrap.className = 'tab-fav';
  if (favIconUrl && (favIconUrl.startsWith('https://') || favIconUrl.startsWith('data:'))) {
    wrap.style.background = 'rgba(255,255,255,0.06)';
    const img = document.createElement('img');
    img.style.cssText = 'width:16px;height:16px;object-fit:contain;display:block;border-radius:3px';
    img.src = favIconUrl;
    img.onerror = () => {
      wrap.style.background = cb;
      wrap.style.color = cf;
      wrap.textContent = letter || '?';
    };
    wrap.appendChild(img);
  } else {
    wrap.style.background = cb;
    wrap.style.color = cf;
    wrap.textContent = letter || '?';
  }
  return wrap;
}

// ─── Notification tabs (Needs attention) ────────────────────────────────────────
// Live tabs with an unread badge in the title or playing audio. Only surfaced
// when the user hasn't typed a query and the setting is enabled.
function getNotificationTabs() {
  if (!tabosaurusState?.settings?.flagNotificationTabs) return [];
  if (query.trim()) return [];
  if (!tabosaurusState?.tabs) return [];
  return Object.values(tabosaurusState.tabs)
    .filter(t => t.liveTabId !== null && ((t.unreadCount || 0) > 0 || t.audible) &&
        !(tabosaurusState.shareMode?.on && t.sensitive) && !t.spotlightHidden)
    .sort((a, b) => (b.unreadCount || 0) - (a.unreadCount || 0))
    .slice(0, 8);
}

function notifIndicator(tab) {
  if ((tab.unreadCount || 0) > 0) {
    return `<span class="notif-badge">${Number(tab.unreadCount) > 99 ? '99+' : Number(tab.unreadCount)}</span>`;
  }
  return `<span class="notif-audio" title="Playing audio">♪</span>`;
}

function renderNotificationResults(tabs) {
  const section = document.getElementById('notif-section');
  const list    = document.getElementById('notif-list');
  list.innerHTML = '';
  if (!tabs.length) { section.classList.add('hidden'); return; }
  section.classList.remove('hidden');
  tabs.forEach(tab => {
    const proj = tabosaurusState.projects[tab.projectId];
    const row  = document.createElement('div');
    row.className = 'tab-row nav-row';
    row.dataset.type = 'tab';
    row.dataset.id   = tab.id;
    row.appendChild(makeFaviconEl(tab.favIconUrl, tab.letter, tab.cb, tab.cf));
    const body = document.createElement('div');
    body.className = 'tab-body';
    body.innerHTML = `
      <div class="tab-title-text">${tab.sensitive ? '🔒 ' : ''}${esc(tab.title || tab.url || '(no title)')}</div>
      <div class="tab-url-text">${esc(shortUrl(tab.url))}</div>`;
    const meta = document.createElement('div');
    meta.className = 'tab-meta';
    meta.innerHTML = `
      ${proj ? `<div class="proj-tag"><span class="proj-dot" style="background:${esc(proj.color)}"></span>${esc(proj.name)}</div>` : ''}
      ${notifIndicator(tab)}`;
    const closeBtn = document.createElement('button');
    closeBtn.className = 'tab-close';
    closeBtn.title = 'Close tab';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', e => { e.stopPropagation(); closeTabEntry(tab.id); });
    row.appendChild(body);
    row.appendChild(meta);
    row.appendChild(closeBtn);
    row.addEventListener('click', () => jumpToTab(tab.id));
    row.addEventListener('mouseenter', () => { if (!mouseHasMoved) return; selIdx = navRows().indexOf(row); highlightSel(); });
    list.appendChild(row);
  });
}

function renderPinnedResults(tabs) {
  const section = document.getElementById('pinned-section');
  const list    = document.getElementById('pinned-list');
  list.innerHTML = '';
  if (!tabs.length) { section.classList.add('hidden'); return; }
  section.classList.remove('hidden');
  tabs.forEach(tab => {
    const isLive = tab.liveTabId !== null;
    const proj   = tabosaurusState.projects[tab.projectId];
    const row    = document.createElement('div');
    row.className = 'tab-row nav-row';
    row.dataset.type = 'tab';
    row.dataset.id   = tab.id;
    row.appendChild(makeFaviconEl(tab.favIconUrl, tab.letter, tab.cb, tab.cf));
    const body = document.createElement('div');
    body.className = 'tab-body';
    body.innerHTML = `
      <div class="tab-title-text">${tab.sensitive ? '🔒 ' : ''}${esc(tab.title || tab.url || '(no title)')}</div>
      <div class="tab-url-text">${esc(shortUrl(tab.url))}</div>`;
    const meta = document.createElement('div');
    meta.className = 'tab-meta';
    meta.innerHTML = `
      ${proj ? `<div class="proj-tag"><span class="proj-dot" style="background:${esc(proj.color)}"></span>${esc(proj.name)}</div>` : ''}
      <div class="state-tag" style="color:${isLive ? '#5ed0a4' : '#7a7b82'}">
        <span class="state-dot" style="background:${isLive ? '#3ac08a' : '#5a5b62'}"></span>
        ${isLive ? 'Open' : 'Saved'}
      </div>`;
    const pinBtn = document.createElement('button');
    pinBtn.className = 'tab-action-btn';
    pinBtn.title = 'Unpin tab';
    pinBtn.innerHTML = '📌';
    pinBtn.addEventListener('click', e => { e.stopPropagation(); unpinTabEntry(tab.id); });
    const closeBtn = document.createElement('button');
    closeBtn.className = 'tab-close';
    closeBtn.title = 'Close tab';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', e => { e.stopPropagation(); closeTabEntry(tab.id); });
    row.appendChild(body);
    row.appendChild(meta);
    row.appendChild(pinBtn);
    row.appendChild(closeBtn);
    row.addEventListener('click', () => jumpToTab(tab.id));
    row.addEventListener('mouseenter', () => { if (!mouseHasMoved) return; selIdx = navRows().indexOf(row); highlightSel(); });
    list.appendChild(row);
  });
}

function renderTabResults(tabs) {
  const list = document.getElementById('tabs-list');
  list.innerHTML = '';

  tabs.forEach(tab => {
    const isLive = tab.liveTabId !== null;
    const proj   = tabosaurusState.projects[tab.projectId];
    const row    = document.createElement('div');
    row.className    = 'tab-row nav-row';
    row.dataset.type = 'tab';
    row.dataset.id   = tab.id;
      row.appendChild(makeFaviconEl(tab.favIconUrl, tab.letter, tab.cb, tab.cf));
      const body = document.createElement('div');
      body.className = 'tab-body';
      body.innerHTML = `
        <div class="tab-title-text">${tab.sensitive ? '🔒 ' : ''}${esc(tab.title || tab.url || '(no title)')}</div>
        <div class="tab-url-text">${esc(shortUrl(tab.url))}</div>`;
      const meta = document.createElement('div');
      meta.className = 'tab-meta';
      meta.innerHTML = `
        ${proj ? `<div class="proj-tag"><span class="proj-dot" style="background:${esc(proj.color)}"></span>${esc(proj.name)}</div>` : ''}
        <div class="state-tag" style="color:${isLive ? '#5ed0a4' : '#7a7b82'}">
          <span class="state-dot" style="background:${isLive ? '#3ac08a' : '#5a5b62'}"></span>
          ${isLive ? 'Open' : 'Saved'}
        </div>`;
      const pinBtn = document.createElement('button');
      pinBtn.className = 'tab-action-btn';
      pinBtn.title = 'Pin tab';
      pinBtn.innerHTML = '📌';
      pinBtn.addEventListener('click', e => { e.stopPropagation(); pinTabEntry(tab.id); });
      const closeBtn = document.createElement('button');
      closeBtn.className = 'tab-close';
      closeBtn.title = 'Close tab';
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', e => { e.stopPropagation(); closeTabEntry(tab.id); });
      row.appendChild(body);
      row.appendChild(meta);
      row.appendChild(pinBtn);
      row.appendChild(closeBtn);
    row.addEventListener('click',      () => jumpToTab(tab.id));
    row.addEventListener('mouseenter', () => { if (!mouseHasMoved) return; selIdx = navRows().indexOf(row); highlightSel(); });
    list.appendChild(row);
  });

  document.getElementById('tabs-label').textContent = query.trim()
    ? `Tabs · ${tabs.length} match`
    : 'Recent tabs';
  document.getElementById('result-count').textContent = tabs.length + ' tabs';
}

// ─── History results ──────────────────────────────────────────────────────────

async function fetchAndRenderHistory(q, tabUrls) {
  let items = [];
  try {
    const resp = await chrome.runtime.sendMessage({ type: 'searchHistory', query: q, maxResults: 8 });
    const raw = resp?.results || [];
    if (query.trim() !== q) return; // stale
    const ql = q.toLowerCase();
    const seenUrl   = new Set();
    const seenTitle = new Set();
    items = raw.filter(h => {
      if (!h.url) return false;
      if (tabUrls.has(h.url)) return false;
      if (!h.title.toLowerCase().includes(ql) && !h.url.toLowerCase().includes(ql)) return false;
      if (seenUrl.has(h.url)) return false;
      if (seenTitle.has(h.title)) return false;
      seenUrl.add(h.url);
      seenTitle.add(h.title);
      return true;
    }).slice(0, 8);
  } catch {}
  renderHistoryResults(items);
  highlightSel();
}

function renderHistoryResults(items) {
  const section = document.getElementById('history-section');
  const list    = document.getElementById('history-list');
  list.innerHTML = '';
  if (!items.length) { section.classList.add('hidden'); return; }
  section.classList.remove('hidden');
  items.forEach(item => {
    const row = document.createElement('div');
    row.className    = 'hist-row nav-row';
    row.dataset.type = 'history';
    row.dataset.url  = item.url;
      const domain = (() => { try { return new URL(item.url).hostname; } catch { return '?'; } })();
      const letter = domain.replace(/^www\./, '').charAt(0).toUpperCase();
      row.appendChild(makeFaviconEl(item.favIconUrl, letter, 'rgba(255,255,255,0.08)', '#9a9ba0'));
      const body = document.createElement('div');
      body.className = 'tab-body';
      body.innerHTML = `
        <div class="tab-title-text">${esc(item.title || item.url)}</div>
        <div class="tab-url-text">${esc(shortUrl(item.url))}</div>`;
      const closeBtn = document.createElement('button');
      closeBtn.className = 'tab-close';
      closeBtn.title = 'Remove from history';
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', e => { e.stopPropagation(); deleteHistoryEntry(item.url); });
      row.appendChild(body);
      row.appendChild(closeBtn);
    row.addEventListener('click',      () => { chrome.tabs.create({ url: item.url }); window.close(); });
    row.addEventListener('mouseenter', () => { if (!mouseHasMoved) return; selIdx = navRows().indexOf(row); highlightSel(); });
    list.appendChild(row);
  });
}

// ─── Bookmark results ─────────────────────────────────────────────────────────

async function fetchAndRenderBookmarks(q, tabUrls) {
  let items = [];
  try {
    const resp = await chrome.runtime.sendMessage({ type: 'searchBookmarks', query: q, maxResults: 6 });
    if (query.trim() !== q) return; // stale
    items = (resp.results || []).filter(b => b.url && !tabUrls.has(b.url)).slice(0, 6);
  } catch {}
  renderBookmarkResults(items);
  highlightSel();
}

function renderBookmarkResults(items) {
  const section = document.getElementById('bookmarks-section');
  const list    = document.getElementById('bookmarks-list');
  list.innerHTML = '';
  if (!items.length) { section.classList.add('hidden'); return; }
  section.classList.remove('hidden');
  items.forEach(item => {
    const row = document.createElement('div');
    row.className    = 'hist-row nav-row';
    row.dataset.type = 'bookmark';
    row.dataset.url  = item.url;
    const domain = (() => { try { return new URL(item.url).hostname; } catch { return '?'; } })();
    const letter = domain.replace(/^www\./, '').charAt(0).toUpperCase();
    row.appendChild(makeFaviconEl(item.favIconUrl, letter, 'rgba(255,255,255,0.08)', '#9a9ba0'));
    const body = document.createElement('div');
    body.className = 'tab-body';
    body.innerHTML = `
      <div class="tab-title-text">${esc(item.title || item.url)}</div>
      <div class="tab-url-text">${esc(shortUrl(item.url))}</div>`;
    row.appendChild(body);
    row.addEventListener('click', () => { chrome.tabs.create({ url: item.url }); window.close(); });
    row.addEventListener('mouseenter', () => { if (!mouseHasMoved) return; selIdx = navRows().indexOf(row); highlightSel(); });
    list.appendChild(row);
  });
}

// ─── Google search row ────────────────────────────────────────────────────────

function renderSearchRow(q) {
  const section = document.getElementById('search-section');
  const list    = document.getElementById('search-list');
  list.innerHTML = '';
  if (!q) { section.classList.add('hidden'); return; }
  section.classList.remove('hidden');
  const row = document.createElement('div');
  row.className    = 'search-row-item nav-row';
  row.dataset.type  = 'search';
  row.dataset.query = q;
  row.innerHTML = `
    <div class="search-icon">⌕</div>
    <span class="search-label">Search Google for <em>${esc(q)}</em></span>`;
  row.addEventListener('click', () => {
    chrome.tabs.create({ url: `https://www.google.com/search?q=${encodeURIComponent(q)}` });
    window.close();
  });
  row.addEventListener('mouseenter', () => { if (!mouseHasMoved) return; selIdx = navRows().indexOf(row); highlightSel(); });
  list.appendChild(row);
}

// ─── Command results ──────────────────────────────────────────────────────────

function renderCommandResults(cmds) {
  const list = document.getElementById('commands-list');
  list.innerHTML = '';
  cmds.forEach(c => {
    const row = document.createElement('div');
    row.className = 'cmd-row nav-row';
    row.dataset.type   = 'command';
    row.dataset.action = c.action;
    row.innerHTML = `
      <div class="cmd-icon">${c.glyph}</div>
      <span class="cmd-label">${esc(c.label)}</span>
      ${c.kbd ? `<span class="cmd-kbd">${c.kbd}</span>` : ''}`;
    row.addEventListener('click', () => runCommand(c.action));
    row.addEventListener('mouseenter', () => { if (!mouseHasMoved) return; selIdx = navRows().indexOf(row); highlightSel(); });
    list.appendChild(row);
  });
}

// ─── Update ───────────────────────────────────────────────────────────────────

function updateResults() {
  if (pickerMode) { renderProjectPicker(); return; }

  const trimmed    = query.trim();
  const cmdMode    = trimmed.startsWith('/');
  const sxsEnabled = tabosaurusState?.settings?.openSideBySide !== false;

  document.getElementById('tabs-section').classList.toggle('hidden', cmdMode);

  if (cmdMode) {
    document.getElementById('tabs-list').innerHTML = ''; // stale tab rows are hidden but still .nav-row
    const cmdQuery = trimmed.slice(1).trim().toLowerCase();
    const cmdResults = COMMANDS.map(shareLabel).filter(c =>
      (c.action !== 'sideBySide' || sxsEnabled) &&
      (!cmdQuery || c.label.toLowerCase().includes(cmdQuery))
    );
    renderNotificationResults([]);
    renderPinnedResults([]);
    renderCommandResults(cmdResults);
    renderSearchRow('');
    renderBookmarkResults([]);
    renderHistoryResults([]);
    clearTimeout(historyDebounce);
    document.getElementById('result-count').textContent =
      cmdResults.length + (cmdResults.length === 1 ? ' command' : ' commands');
    selIdx = 0; // always highlight the closest match
    highlightSel();
    return;
  }

  const notifTabs = getNotificationTabs();
  const notifIds  = new Set(notifTabs.map(t => t.id));
  const pinnedTabs = trimmed ? [] : getPinnedTabs();
  const pinnedIds = new Set(pinnedTabs.map(t => t.id));
  const tabResults = getTabResults().filter(t => !notifIds.has(t.id) && !pinnedIds.has(t.id));
  const cmdResults = COMMANDS.map(shareLabel).filter(c =>
    (c.action !== 'sideBySide' || sxsEnabled) &&
    (!trimmed || c.label.toLowerCase().includes(trimmed.toLowerCase()))
  );

  renderNotificationResults(notifTabs);
  renderPinnedResults(pinnedTabs);
  renderTabResults(tabResults);
  renderCommandResults(cmdResults);
  renderSearchRow(trimmed);
  renderBookmarkResults([]); // clear while query changes
  renderHistoryResults([]);  // clear while query changes

  selIdx = Math.min(selIdx, Math.max(0, navRows().length - 1));
  highlightSel();

  clearTimeout(historyDebounce);
  if (trimmed) {
    const q = trimmed;
    const tabUrls = new Set(tabResults.map(t => t.url));
    historyDebounce = setTimeout(() => {
      fetchAndRenderBookmarks(q, tabUrls);
      fetchAndRenderHistory(q, tabUrls);
    }, 150);
  }
}

// ─── Keyboard navigation ──────────────────────────────────────────────────────

function handleKey(e) {
  if (pickerMode) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); exitPicker(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      const row = navRows()[selIdx];
      if (row?.dataset.type === 'project') pickProject(row.dataset.id);
      return;
    }
    // Arrow keys fall through to the generic navigation below.
  }

  const rows = navRows();

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    reanchorSelToView();
    selIdx = Math.min(selIdx + 1, rows.length - 1);
    highlightSel(); scrollSelIntoView();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    reanchorSelToView();
    selIdx = Math.max(selIdx - 1, 0);
    highlightSel(); scrollSelIntoView();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    activateRow(rows[selIdx]);
  } else if (e.key === 'Tab') {
    // Not a modifier combo — just opts into number shortcuts despite a
    // typed query, since a bare digit can't otherwise be told apart from
    // a character the user wants typed into the search box.
    e.preventDefault();
    listFocusMode = true;
    renderNumberBadges();
  } else if (/^[1-5]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && numbersActive()) {
    e.preventDefault();
    activateRow(numberEligibleRows()[Number(e.key) - 1]);
  } else if (e.ctrlKey && (e.key === 'Backspace' || e.key === 'Delete')) {
    const row = rows[selIdx];
    if (row?.dataset.type === 'tab') {
      e.preventDefault(); closeTabEntry(row.dataset.id);
    } else if (row?.dataset.type === 'history') {
      e.preventDefault(); deleteHistoryEntry(row.dataset.url);
    }
  }
}

function activateRow(row) {
  if (!row) return;
  const type = row.dataset.type;
  if      (type === 'tab')      jumpToTab(row.dataset.id);
  else if (type === 'bookmark') { chrome.tabs.create({ url: row.dataset.url }); window.close(); }
  else if (type === 'history')  { chrome.tabs.create({ url: row.dataset.url }); window.close(); }
  else if (type === 'search')   { chrome.tabs.create({ url: `https://www.google.com/search?q=${encodeURIComponent(row.dataset.query)}` }); window.close(); }
  else if (type === 'command')  runCommand(row.dataset.action);
}

// ─── Actions ──────────────────────────────────────────────────────────────────

// Brief inline feedback in the footer count, then close.
function flash(msg) {
  document.getElementById('result-count').textContent = msg;
  setTimeout(() => window.close(), 700);
}

async function jumpToTab(tabEntryId) {
  const r = await chrome.runtime.sendMessage({ type: 'focusTab', tabEntryId });
  if (r?.error === 'hidden-while-sharing') return flash('Hidden while sharing');
  window.close();
}

async function closeTabEntry(tabEntryId) {
  await chrome.runtime.sendMessage({ type: 'closeTab', tabEntryId });
  updateResults();
}

async function pinTabEntry(tabEntryId) {
  await chrome.runtime.sendMessage({ type: 'pinTab', tabEntryId });
  updateResults();
}

async function unpinTabEntry(tabEntryId) {
  await chrome.runtime.sendMessage({ type: 'unpinTab', tabEntryId });
  updateResults();
}

async function deleteHistoryEntry(url) {
  try { await chrome.history.deleteUrl({ url }); } catch {}
  updateResults();
}

async function runCommand(action) {
  switch (action) {
    case 'switchProject':
      enterPicker();
      break;
    case 'openDashboard':
      await chrome.runtime.sendMessage({ type: 'openDashboard' });
      window.close();
      break;
    case 'openStats':
      await chrome.runtime.sendMessage({ type: 'openDashboard', view: 'stats' });
      window.close();
      break;
    case 'closeSafely':
      if (confirm('Close all tabs safely? Your projects will be saved and can be restored anytime.')) {
        await chrome.runtime.sendMessage({ type: 'closeSafely' });
        window.close();
      }
      break;
    case 'newProject': {
      const name = prompt('New project name:');
      if (name?.trim()) {
        await chrome.runtime.sendMessage({ type: 'createProject', name: name.trim() });
      }
      break;
    }
    case 'mergeDuplicates': {
      const { dupUrls, extraTabs } = await chrome.runtime.sendMessage({ type: 'getDuplicateCount' });
      if (extraTabs === 0) { alert('No duplicate tabs found.'); break; }
      const ok = confirm(`Merge ${extraTabs} duplicate tab entr${extraTabs === 1 ? 'y' : 'ies'} across ${dupUrls} URL${dupUrls === 1 ? '' : 's'}?\n\nThe most recently active copy of each URL will be kept.`);
      if (ok) { await chrome.runtime.sendMessage({ type: 'mergeDuplicates' }); window.close(); }
      break;
    }
    case 'sideBySide': {
      // This fallback spotlight only opens on restricted pages (chrome://, newtab)
      // where there is no real page URL to split.
      alert('Side by side is only available on regular web pages.');
      break;
    }
    case 'toggleSensitiveSite': {
      const url = tabosaurusState?.tabs?.[currentTabEntryId]?.url;
      if (!url) { document.getElementById('result-count').textContent = 'Not available on this page'; break; }
      const r = await chrome.runtime.sendMessage({ type: 'toggleSensitiveSite', url });
      flash(r?.ok ? (r.added ? 'Marked sensitive' : 'Unmarked') : 'Not available on this page');
      break;
    }
    case 'toggleShareMode':
      await chrome.runtime.sendMessage({ type: 'setShareMode', on: !tabosaurusState?.shareMode?.on });
      window.close();
      break;
    default: break;
  }
}

// ─── Project picker (Switch project) ────────────────────────────────────────

function enterPicker() {
  pickerMode = true;
  query = '';
  const input = document.getElementById('query');
  input.value = '';
  input.placeholder = 'Filter projects…';
  input.focus();
  ['notif-section', 'bookmarks-section', 'history-section', 'search-section', 'commands-section']
    .forEach(id => document.getElementById(id).classList.add('hidden'));
  document.getElementById('tabs-section').classList.remove('hidden');
  document.getElementById('tabs-label').textContent = 'Switch to project';
  selIdx = 0;
  renderProjectPicker();
}

function exitPicker() {
  pickerMode = false;
  const input = document.getElementById('query');
  input.value = '';
  input.placeholder = 'Search tabs, history, commands…';
  query = '';
  document.getElementById('commands-section').classList.remove('hidden');
  selIdx = 0;
  updateResults();
}

function renderProjectPicker() {
  const list = document.getElementById('tabs-list');
  list.innerHTML = '';
  const q = query.trim().toLowerCase();
  const active = tabosaurusState?.viewedProjectId;
  const projs = (tabosaurusState?.projectOrder || [])
    .map(id => tabosaurusState.projects[id])
    .filter(Boolean)
    .filter(p => !(tabosaurusState.shareMode?.on && p.sensitive))
    .filter(p => !q || p.name.toLowerCase().includes(q));
  document.getElementById('tabs-label').textContent = 'Switch to project';
  document.getElementById('result-count').textContent = projs.length + ' projects';
  if (!projs.length) {
    list.innerHTML = '<div class="tab-url-text" style="padding:12px 14px">No projects match.</div>';
    return;
  }
  projs.forEach(p => {
    const count = Object.values(tabosaurusState.tabs).filter(t => t.projectId === p.id).length;
    const isActive = p.id === active;
    const row = document.createElement('div');
    row.className = 'tab-row nav-row';
    row.dataset.type = 'project';
    row.dataset.id = p.id;
    const dot = document.createElement('div');
    dot.className = 'tab-fav';
    dot.style.background = p.color || '#4aa3e8';
    row.appendChild(dot);
    const body = document.createElement('div');
    body.className = 'tab-body';
    body.innerHTML = `
      <div class="tab-title-text">${esc(p.name)}${isActive ? ' · current' : ''}</div>
      <div class="tab-url-text">${count} tab${count === 1 ? '' : 's'}</div>`;
    row.appendChild(body);
    row.addEventListener('click', () => pickProject(p.id));
    row.addEventListener('mouseenter', () => { if (!mouseHasMoved) return; selIdx = navRows().indexOf(row); highlightSel(); });
    list.appendChild(row);
  });
  selIdx = Math.min(selIdx, projs.length - 1);
  highlightSel();
}

async function pickProject(projId) {
  await chrome.runtime.sendMessage({ type: 'setViewedProject', projectId: projId });
  window.close();
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function shortUrl(url) {
  try {
    const u = new URL(url || '');
    const path = u.pathname.replace(/\/$/, '');
    return u.hostname + (path.length > 40 ? path.slice(0, 40) + '…' : path);
  } catch { return (url || '').slice(0, 60); }
}

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── Start ────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', init);
