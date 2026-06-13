// spotlight.js — Tabosaurus Spotlight Search (popup fallback)
'use strict';

// ─── State ────────────────────────────────────────────────────────────────────

let tabosaurusState       = null;
let query           = '';
let selIdx          = 0;
let historyDebounce = null;
let mouseHasMoved   = false;

const COMMANDS = [
  { glyph: '⇥',  label: 'Switch to next project',  kbd: '',      action: 'switchProject'  },
  { glyph: '❏',  label: 'Open side by side',        kbd: '',      action: 'sideBySide'     },
  { glyph: '+',  label: 'New project',               kbd: '',      action: 'newProject'     },
  { glyph: '▦',  label: 'Open dashboard',            kbd: '⌥⇧D',  action: 'openDashboard'  },
  { glyph: '⧉',  label: 'Merge duplicate tabs',      kbd: '',      action: 'mergeDuplicates' },
  { glyph: '⏻',  label: 'Close everything safely',  kbd: '',      action: 'closeSafely'    },
];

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
  } catch (e) {
    tabosaurusState = { projects: {}, projectOrder: [], tabs: {}, settings: {} };
  }

  applyTheme(tabosaurusState?.settings);
  updateResults();

  const input = document.getElementById('query');
  input.focus();
  input.addEventListener('input', () => {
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

function highlightSel() {
  const rows = navRows();
  selIdx = Math.min(selIdx, Math.max(0, rows.length - 1));
  rows.forEach((r, i) => r.classList.toggle('selected', i === selIdx));
}

function scrollSelIntoView() {
  document.querySelector('.nav-row.selected')?.scrollIntoView({ block: 'nearest' });
}

// ─── Tab results ──────────────────────────────────────────────────────────────

function getTabResults() {
  if (!tabosaurusState?.tabs) return [];
  const tabs = Object.values(tabosaurusState.tabs);
  const q = query.trim().toLowerCase();
  if (!q) {
    // Show ALL active (open) tabs, preserving the existing order — no 10-item cap.
    return tabs
      .filter(t => t.liveTabId !== null)
      .sort((a, b) => (b.lastActiveAt ?? b.addedAt) - (a.lastActiveAt ?? a.addedAt));
  }
  const scored = [];
  for (const tab of tabs) {
    const hay = `${tab.title} ${tab.url} ${projectName(tab.projectId)}`.toLowerCase();
    if (hay.includes(q)) {
      const ti = tab.title.toLowerCase().indexOf(q);
      scored.push({ tab, score: ti >= 0 ? ti : 1000 });
    }
  }
  return scored.sort((a, b) => a.score - b.score).slice(0, 12).map(s => s.tab);
}

function projectName(pid) { return tabosaurusState?.projects?.[pid]?.name || ''; }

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
        <div class="tab-title-text">${esc(tab.title || tab.url || '(no title)')}</div>
        <div class="tab-url-text">${esc(shortUrl(tab.url))}</div>`;
      const meta = document.createElement('div');
      meta.className = 'tab-meta';
      meta.innerHTML = `
        ${proj ? `<div class="proj-tag"><span class="proj-dot" style="background:${proj.color}"></span>${esc(proj.name)}</div>` : ''}
        <div class="state-tag" style="color:${isLive ? '#5ed0a4' : '#7a7b82'}">
          <span class="state-dot" style="background:${isLive ? '#3ac08a' : '#5a5b62'}"></span>
          ${isLive ? 'Open' : 'Saved'}
        </div>`;
      const closeBtn = document.createElement('button');
      closeBtn.className = 'tab-close';
      closeBtn.title = 'Close tab';
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', e => { e.stopPropagation(); closeTabEntry(tab.id); });
      row.appendChild(body);
      row.appendChild(meta);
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
    const raw = await chrome.history.search({ text: q, maxResults: 8, startTime: 0 });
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
  row.addEventListener('mouseenter', () => { selIdx = navRows().indexOf(row); highlightSel(); });
  list.appendChild(row);
}

// ─── Command results ──────────────────────────────────────────────────────────

function renderCommandResults(cmds) {
  const list = document.getElementById('commands-list');
  list.innerHTML = '';
  cmds.forEach(c => {
    const row = document.createElement('div');
    row.className = 'cmd-row';
    row.innerHTML = `
      <div class="cmd-icon">${c.glyph}</div>
      <span class="cmd-label">${esc(c.label)}</span>
      ${c.kbd ? `<span class="cmd-kbd">${c.kbd}</span>` : ''}`;
    row.addEventListener('click', () => runCommand(c.action));
    list.appendChild(row);
  });
}

// ─── Update ───────────────────────────────────────────────────────────────────

function updateResults() {
  const tabResults = getTabResults();
  const cmdResults = COMMANDS.filter(c =>
    !query.trim() || c.label.toLowerCase().includes(query.toLowerCase())
  );

  renderTabResults(tabResults);
  renderCommandResults(cmdResults);
  renderSearchRow(query.trim());
  renderBookmarkResults([]); // clear while query changes
  renderHistoryResults([]);  // clear while query changes

  selIdx = Math.min(selIdx, Math.max(0, navRows().length - 1));
  highlightSel();

  clearTimeout(historyDebounce);
  if (query.trim()) {
    const q = query.trim();
    const tabUrls = new Set(tabResults.map(t => t.url));
    historyDebounce = setTimeout(() => {
      fetchAndRenderBookmarks(q, tabUrls);
      fetchAndRenderHistory(q, tabUrls);
    }, 150);
  }
}

// ─── Keyboard navigation ──────────────────────────────────────────────────────

function handleKey(e) {
  const rows = navRows();

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    selIdx = Math.min(selIdx + 1, rows.length - 1);
    highlightSel(); scrollSelIntoView();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    selIdx = Math.max(selIdx - 1, 0);
    highlightSel(); scrollSelIntoView();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const row = rows[selIdx];
    if (!row) return;
    const type = row.dataset.type;
    if      (type === 'tab')      jumpToTab(row.dataset.id);
    else if (type === 'bookmark') { chrome.tabs.create({ url: row.dataset.url }); window.close(); }
    else if (type === 'history')  { chrome.tabs.create({ url: row.dataset.url }); window.close(); }
    else if (type === 'search')   { chrome.tabs.create({ url: `https://www.google.com/search?q=${encodeURIComponent(row.dataset.query)}` }); window.close(); }
  } else if (e.ctrlKey && (e.key === 'Backspace' || e.key === 'Delete')) {
    const row = rows[selIdx];
    if (row?.dataset.type === 'tab') {
      e.preventDefault(); closeTabEntry(row.dataset.id);
    } else if (row?.dataset.type === 'history') {
      e.preventDefault(); deleteHistoryEntry(row.dataset.url);
    }
  }
}

// ─── Actions ──────────────────────────────────────────────────────────────────

async function jumpToTab(tabEntryId) {
  await chrome.runtime.sendMessage({ type: 'focusTab', tabEntryId });
  window.close();
}

async function closeTabEntry(tabEntryId) {
  await chrome.runtime.sendMessage({ type: 'closeTab', tabEntryId });
  updateResults();
}

async function deleteHistoryEntry(url) {
  try { await chrome.history.deleteUrl({ url }); } catch {}
  updateResults();
}

async function runCommand(action) {
  switch (action) {
    case 'openDashboard':
      await chrome.runtime.sendMessage({ type: 'openDashboard' });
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
    default: break;
  }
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
