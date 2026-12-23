// sidebar.js — Tabosaurus Sidebar Panel
'use strict';

// ─── Constants ────────────────────────────────────────────────────────────────

const PROJECT_COLORS = [
  '#e0a13a','#4aa3e8','#e0556f','#3ac08a',
  '#9a6ff5','#7c83ff','#ec7d90','#5ed0a4',
  '#c4a0f5','#6fb6ee','#f4a36a','#60c8b8',
];

// ─── State ────────────────────────────────────────────────────────────────────

let state = null;
let view = 'list';       // 'list' | 'detail'
let detailProjectId = null;
let pendingColor = null;
let ctxMenu = null;

// ─── Bootstrap ────────────────────────────────────────────────────────────────

async function init() {
  try {
    const resp = await chrome.runtime.sendMessage({ type: 'getState' });
    state = resp.state;
    applyTheme();
    render();
  } catch (e) {
    document.getElementById('root').innerHTML =
      '<div class="loading">Loading…</div>';
  }
}

// Re-render whenever background saves new state to storage
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.tabosaurusState) {
    state = changes.tabosaurusState.newValue;
    applyTheme();
    render();
  }
});

function applyTheme() {
  const theme = state?.settings?.theme || 'system';
  document.documentElement.setAttribute('data-theme', theme);
}

// ─── Render ───────────────────────────────────────────────────────────────────

function render() {
  if (!state) return;
  closeCtxMenu();
  const root = document.getElementById('root');
  root.innerHTML = '';
  if (view === 'detail' && detailProjectId) {
    root.appendChild(buildDetail(detailProjectId));
  } else {
    root.appendChild(buildList());
  }
}

// ── Project list view ─────────────────────────────────────────────────────────

function buildList() {
  const frag = document.createDocumentFragment();

  // Header
  const header = el('div', { class: 'header' }, [
    el('div', { class: 'logo' }, [
      el('div', { class: 'logo-mark' }),
      el('span', { class: 'logo-name' }, 'Tabosaurus'),
    ]),
    btn('btn-icon', '+', newProjectModal, 'New project'),
  ]);
  frag.appendChild(header);

  // Search / spotlight trigger
  const searchBar = el('button', { class: 'search-bar', title: 'Search tabs (Ctrl+Shift+K)' }, [
    el('span', { class: 'search-icon' }, '⌕'),
    el('span', { class: 'search-placeholder' }, 'Search tabs…'),
    el('kbd', {}, '⌃⇧K'),
  ]);
  searchBar.addEventListener('click', openSpotlight);
  frag.appendChild(searchBar);

  // "Working in" banner — always shows the active project (where new tabs land)
  const activeId   = state.viewedProjectId || 'inbox';
  const activeProj = state.projects[activeId] || state.projects['inbox'];
  if (activeProj) {
    const banner = el('div', { class: 'working-banner', title: 'New tabs land here · click to open' }, [
      el('span', { class: 'working-label' }, 'Working in'),
      el('span', { class: 'proj-dot', style: `background:${activeProj.color}` }),
      el('span', { class: 'working-name' }, activeProj.name),
    ]);
    banner.addEventListener('click', () => openDetail(activeId));
    frag.appendChild(banner);
  }

  // Projects label
  frag.appendChild(el('div', { class: 'section-label' }, 'Projects'));

  // Project entries
  const list = el('div', { class: 'project-list' });
  for (const projId of state.projectOrder) {
    const proj = state.projects[projId];
    if (!proj) continue;
    if (state.shareMode?.on && proj.sensitive) continue;
    const tabs = tabsOf(projId);
    const liveN = tabs.filter(t => t.liveTabId !== null).length;
    const isActive  = projId === detailProjectId && view === 'detail';
    const isCurrent = projId === (state.viewedProjectId || 'inbox');

    // Build row
    const item = el('div', { class: `project-item${isActive ? ' active' : ''}${isCurrent ? ' current' : ''}` }, [
      el('span', { class: 'proj-dot', style: `background:${proj.color}` }),
      el('span', { class: 'proj-name' }, proj.name),
      proj.sensitive ? el('span', { title: 'Sensitive' }, '🔒') : null,
      tabs.length > 0 ? badge(projId === 'inbox', tabs.length, liveN) : null,
    ].filter(Boolean));

    item.addEventListener('click', () => openDetail(projId));
    item.addEventListener('contextmenu', e => showProjectCtx(e, projId));
    list.appendChild(item);

    if (projId === 'inbox') list.appendChild(el('div', { class: 'divider' }));
  }
  frag.appendChild(list);
  frag.appendChild(el('div', { class: 'spacer' }));

  // Footer
  const footer = el('div', { class: 'footer' }, [
    el('button', { class: 'btn-dashboard' }, [
      el('span', {}, '▦'),
      txt(' Dashboard'),
    ]),
    btn('btn-icon', '⚙', openDashboard, 'Settings & dashboard'),
  ]);
  footer.querySelector('.btn-dashboard').addEventListener('click', openDashboard);
  frag.appendChild(footer);

  const wrap = el('div', { style: 'display:flex;flex-direction:column;height:100%;overflow:hidden' });
  wrap.appendChild(frag);
  return wrap;
}

function badge(isInbox, total, liveCount) {
  if (isInbox) {
    const b = el('span', { class: 'badge-accent' }, String(total));
    return b;
  }
  return el('span', { class: 'badge' }, String(total));
}

// ── Project detail view ───────────────────────────────────────────────────────

function buildDetail(projId) {
  const proj = state.projects[projId];
  // Share mode: never render a sensitive project's name, even if its detail was open.
  if (!proj || (state.shareMode?.on && proj.sensitive)) { view = 'list'; return buildList(); }

  const tabs  = tabsOf(projId);
  const liveN = tabs.filter(t => t.liveTabId !== null).length;
  const savedN = tabs.length - liveN;

  const wrap = el('div', { class: 'detail-wrap' });

  // Header row
  const header = el('div', { class: 'detail-header' }, [
    btn('btn-back', '←', backToList, 'Back'),
    el('span', { class: 'proj-dot', style: `background:${proj.color}` }),
    el('span', { class: 'detail-title' }, proj.name),
    el('span', { class: 'detail-count' }, String(tabs.length)),
  ]);
  wrap.appendChild(header);

  // Stats
  wrap.appendChild(el('div', { class: 'detail-stats' }, `${liveN} open · ${savedN} saved`));

  // Tab list
  const tabList = el('div', { class: 'detail-tabs' });
  if (tabs.length === 0) {
    tabList.appendChild(el('div', { style: 'padding:24px 12px;text-align:center;color:var(--text-muted);font-size:12px' },
      'No tabs in this project yet.\nAdd tabs by dragging them here from the dashboard.'));
  }
  for (const tab of tabs) {
    tabList.appendChild(buildTabRow(tab, projId));
  }
  wrap.appendChild(tabList);

  // Footer actions
  const footer = el('div', { class: 'detail-footer' });

  const openAllBtn = el('button', { class: 'btn-link accent' }, 'Open all');
  openAllBtn.addEventListener('click', () => restoreProject(projId));

  const showSxs = state?.settings?.openSideBySide !== false;
  const canSxs  = showSxs && tabs.length >= 2;
  const sxsBtn  = showSxs
    ? el('button', { class: `btn-link${canSxs ? '' : ' disabled'}`, ...(canSxs ? {} : { title: 'Need at least 2 tabs', disabled: '' }) }, 'Side by side')
    : null;
  if (canSxs) sxsBtn.addEventListener('click', () => openSideBySide(projId));

  const dashBtn = el('button', { class: 'btn-link muted' }, 'Dashboard ↗');
  dashBtn.addEventListener('click', openDashboard);

  footer.appendChild(openAllBtn);
  if (sxsBtn) {
    footer.appendChild(el('span', { class: 'dot-sep' }, '·'));
    footer.appendChild(sxsBtn);
  }
  footer.appendChild(el('span', { class: 'spacer', style: 'flex:1' }));
  footer.appendChild(dashBtn);
  wrap.appendChild(footer);

  return wrap;
}

function buildTabRow(tab, projId) {
  const isLive = tab.liveTabId !== null;
  const row = el('div', { class: 'detail-tab-item' }, [
    el('span', { class: 'tab-favicon', style: `background:${tab.cb};color:${tab.cf}` }, tab.letter || '?'),
    el('div', { class: 'tab-info' }, [
      el('div', { class: 'tab-title' }, tab.title || tab.url || '(no title)'),
      el('div', { class: 'tab-url' }, shortUrl(tab.url)),
    ]),
    el('button', { class: 'tab-close-btn', title: isLive ? 'Close tab' : 'Remove saved entry' }, '×'),
    el('span', { class: `tab-dot ${isLive ? 'live' : 'saved'}` }),
  ]);

  row.addEventListener('click', e => {
    if (e.target.classList.contains('tab-close-btn')) return;
    focusTab(tab.id);
  });
  row.querySelector('.tab-close-btn').addEventListener('click', e => {
    e.stopPropagation();
    if (isLive) closeTab(tab.id);
    else chrome.runtime.sendMessage({ type: 'removeTabEntries', tabEntryIds: [tab.id] });
  });

  return row;
}

// ─── Actions ──────────────────────────────────────────────────────────────────

function openDetail(projId) {
  view = 'detail';
  detailProjectId = projId;
  chrome.runtime.sendMessage({ type: 'setViewedProject', projectId: projId });
  render();
}

function backToList() {
  view = 'list';
  render();
}

async function focusTab(tabEntryId) {
  await chrome.runtime.sendMessage({ type: 'focusTab', tabEntryId });
}

async function closeTab(tabEntryId) {
  await chrome.runtime.sendMessage({ type: 'closeTab', tabEntryId });
}

async function restoreProject(projId) {
  await chrome.runtime.sendMessage({ type: 'restoreProject', projectId: projId });
}

async function openSideBySide(projId) {
  const ids = tabsOf(projId).slice(0, 6).map(t => t.id);
  if (ids.length < 2) return;
  await chrome.runtime.sendMessage({ type: 'openSideBySide', tabEntryIds: ids });
}

async function openSpotlight() {
  await chrome.runtime.sendMessage({ type: 'openSpotlight' });
}

async function openDashboard() {
  await chrome.runtime.sendMessage({ type: 'openDashboard' });
}

// ─── New project modal ────────────────────────────────────────────────────────

function newProjectModal() {
  pendingColor = PROJECT_COLORS[0];
  const overlay = document.getElementById('modal-overlay');
  const input   = document.getElementById('modal-input');
  const row     = document.getElementById('color-row');
  const confirm = document.getElementById('modal-confirm');
  const cancel  = document.getElementById('modal-cancel');

  input.value = '';
  row.innerHTML = '';
  for (const c of PROJECT_COLORS) {
    const sw = el('span', { class: `color-swatch${c === pendingColor ? ' sel' : ''}`, style: `background:${c}` });
    sw.addEventListener('click', () => {
      pendingColor = c;
      row.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('sel'));
      sw.classList.add('sel');
    });
    row.appendChild(sw);
  }

  overlay.classList.remove('hidden');
  input.focus();

  const doCreate = async () => {
    const name = input.value.trim();
    if (!name) return;
    confirm.disabled = true;
    await chrome.runtime.sendMessage({ type: 'createProject', name, color: pendingColor });
    overlay.classList.add('hidden');
    confirm.disabled = false;
    view = 'list';
    render();
  };

  confirm.onclick = doCreate;
  cancel.onclick  = () => overlay.classList.add('hidden');
  input.onkeydown = e => { if (e.key === 'Enter') doCreate(); if (e.key === 'Escape') overlay.classList.add('hidden'); };
}

// ─── Context menu (right-click a project) ────────────────────────────────────

function showProjectCtx(e, projId) {
  e.preventDefault();
  closeCtxMenu();

  const proj = state.projects[projId];
  const items = [];

  if (projId !== 'inbox') {
    items.push({ label: '✏ Rename', action: () => renameProject(projId) });
    items.push({ label: '🎨 Change color', action: () => recolorProject(projId) });
    items.push({ label: '📦 Park', action: () => parkProject(projId) });
    items.push({
      label: proj.sensitive ? '🔓 Unmark sensitive' : '🔒 Mark as sensitive',
      action: () => chrome.runtime.sendMessage({ type: 'setProjectSensitive', projectId: projId, sensitive: !proj.sensitive }),
    });
    items.push('divider');
    items.push({ label: '🗑 Delete project', action: () => deleteProject(projId), danger: true });
  } else {
    items.push({ label: '⟳ Sync all tabs', action: async () => {
      await chrome.runtime.sendMessage({ type: 'getState' });
    }});
  }

  const menu = el('div', { class: 'ctx-menu' });
  for (const item of items) {
    if (item === 'divider') { menu.appendChild(el('div', { class: 'ctx-divider' })); continue; }
    const row = el('div', { class: `ctx-item${item.danger ? ' danger' : ''}` }, item.label);
    row.addEventListener('click', () => { closeCtxMenu(); item.action(); });
    menu.appendChild(row);
  }

  document.body.appendChild(menu);
  ctxMenu = menu;

  const rect = { x: e.clientX, y: e.clientY };
  menu.style.left = Math.min(rect.x, window.innerWidth  - menu.offsetWidth  - 8) + 'px';
  menu.style.top  = Math.min(rect.y, window.innerHeight - menu.offsetHeight - 8) + 'px';

  document.addEventListener('click', closeCtxMenu, { once: true });
}

function closeCtxMenu() {
  if (ctxMenu) { ctxMenu.remove(); ctxMenu = null; }
}

async function renameProject(projId) {
  const proj = state.projects[projId];
  const name = prompt('Rename project:', proj.name);
  if (!name?.trim() || name.trim() === proj.name) return;
  await chrome.runtime.sendMessage({ type: 'renameProject', projectId: projId, name: name.trim() });
}

function recolorProject(projId) {
  const proj = state.projects[projId];
  if (!proj) return;

  const overlay = el('div', { class: 'modal-overlay' });
  const box     = el('div', { class: 'modal' });
  const title   = el('div', { class: 'modal-title' }, 'Change color');
  const row     = el('div', { class: 'color-row' });

  for (const c of PROJECT_COLORS) {
    const sw = el('span', { class: `color-swatch${c === proj.color ? ' sel' : ''}`, style: `background:${c}` });
    sw.addEventListener('click', async () => {
      overlay.remove();
      await chrome.runtime.sendMessage({ type: 'recolorProject', projectId: projId, color: c });
    });
    row.appendChild(sw);
  }

  const actions   = el('div', { class: 'modal-actions' });
  const cancelBtn = el('button', { class: 'btn-cancel' }, 'Cancel');
  cancelBtn.addEventListener('click', () => overlay.remove());
  actions.appendChild(cancelBtn);

  box.appendChild(title);
  box.appendChild(row);
  box.appendChild(actions);
  overlay.appendChild(box);
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
}

async function deleteProject(projId) {
  const proj = state.projects[projId];
  if (!confirm(`Delete project "${proj.name}"?\n\nTabs will be moved to Inbox.`)) return;
  if (detailProjectId === projId) { view = 'list'; detailProjectId = null; }
  await chrome.runtime.sendMessage({ type: 'deleteProject', projectId: projId });
}

async function parkProject(projId) {
  await chrome.runtime.sendMessage({ type: 'parkProject', projectId: projId });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function tabsOf(projId) {
  const hide = state.shareMode?.on === true;
  return Object.values(state.tabs).filter(t => t.projectId === projId && !(hide && t.sensitive));
}

function shortUrl(url) {
  try {
    const u = new URL(url || '');
    const path = u.pathname.replace(/\/$/, '');
    return u.hostname + (path.length > 30 ? path.slice(0, 30) + '…' : path);
  } catch { return (url || '').slice(0, 50); }
}

function el(tag, attrs = {}, children = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else e.setAttribute(k, v);
  }
  const ch = Array.isArray(children) ? children : [children];
  for (const c of ch) {
    if (c == null) continue;
    if (c instanceof Node) e.appendChild(c);
    else e.appendChild(document.createTextNode(String(c)));
  }
  return e;
}

function txt(s) { return document.createTextNode(s); }

function btn(cls, label, handler, title) {
  const b = el('button', { class: cls, ...(title ? { title } : {}) }, [label]);
  b.addEventListener('click', handler);
  return b;
}

// ─── Init ─────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', init);
