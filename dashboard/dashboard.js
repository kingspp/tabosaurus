// dashboard.js — Tabosaurus Full-page Dashboard
'use strict';

// ─── Constants ────────────────────────────────────────────────────────────────

const PROJECT_COLORS = [
  '#e0a13a','#4aa3e8','#e0556f','#3ac08a',
  '#9a6ff5','#7c83ff','#ec7d90','#5ed0a4',
  '#c4a0f5','#6fb6ee','#f4a36a','#60c8b8',
];

// ─── State ────────────────────────────────────────────────────────────────────

let state        = null;
let activeView   = 'inbox';   // project id | 'layouts' | 'stats' | 'settings'
let statsPeriod  = 'week';    // 'day' | 'week' | 'month'
let filterQ      = '';
let selected     = new Set(); // Set of tab entry IDs
let moveMenuOpen = false;
let projMenuOpen = false;
let colorPickOpen = false;
let groupBy      = 'none';    // 'none' | 'name' | 'kind' | 'domain' | 'date' | 'window' | 'opens'
let collapsedGroups = new Set(); // Set of `${groupBy}:${groupName}` keys

// drag state
let dragTabIds   = [];        // IDs being dragged (selected, or solo)

// The extension never phones home; a GitHub star is the only usage signal.
const REPO_URL = 'https://github.com/kingspp/tabosaurus';
const STAR_LINE = "100% local, always: your data stays with you, so I can't see you. A ⭐ on GitHub is how I know Tabosaurus helped and is worth more of my time.";
const STAR_SHORT = "100% local, so I can't see you. ⭐ it if it's worth building more.";

// ─── Init ─────────────────────────────────────────────────────────────────────

async function init() {
  try {
    const resp = await chrome.runtime.sendMessage({ type: 'getState' });
    state = resp.state;
  } catch (e) {
    state = { projects: { inbox: { id:'inbox',name:'Inbox',color:'#8b8d98' } }, projectOrder:['inbox'], tabs:{}, settings:{} };
  }
  // Show version in topbar
  const { version } = chrome.runtime.getManifest();
  const versionBadge = document.getElementById('version-badge');
  versionBadge.textContent = `v${version}`;
  versionBadge.title = 'View changelog';
  versionBadge.addEventListener('click', () => openChangelogModal(version));
  applyTheme();
  wireUI();
  const fromHash = () => { if (location.hash === '#stats') setView('stats'); };
  window.addEventListener('hashchange', fromHash);
  render();
  fromHash();
  maybeShowStarPrompt();
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.tabosaurusState) {
    state = changes.tabosaurusState.newValue;
    applyTheme();
    render();
  }
});

const ICON_SUN  = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><line x1="12" y1="2"  x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="4.22" y1="4.22"  x2="6.34" y2="6.34"/><line x1="17.66" y1="17.66" x2="19.78" y2="19.78"/><line x1="2"  y1="12" x2="5"  y2="12"/><line x1="19" y1="12" x2="22" y2="12"/><line x1="4.22" y1="19.78" x2="6.34" y2="17.66"/><line x1="17.66" y1="6.34"  x2="19.78" y2="4.22"/></svg>`;
const ICON_MOON = `<svg viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;

function applyTheme() {
  const theme = state?.settings?.theme || 'system';
  document.documentElement.setAttribute('data-theme', theme);
  // Resolve effective theme (system → detect OS preference)
  const effective = theme === 'system'
    ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
    : theme;
  const btn = document.getElementById('btn-theme');
  if (btn) {
    btn.innerHTML   = effective === 'light' ? ICON_MOON : ICON_SUN;
    btn.title       = effective === 'light' ? 'Switch to dark mode' : 'Switch to light mode';
  }
}

// ─── Wire static UI once ──────────────────────────────────────────────────────

function wireUI() {
  document.getElementById('btn-settings').addEventListener('click', () => setView('settings'));

  document.getElementById('btn-theme').addEventListener('click', async () => {
    const current = state?.settings?.theme || 'system';
    const effective = current === 'system'
      ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
      : current;
    const next = effective === 'light' ? 'dark' : 'light';
    await chrome.runtime.sendMessage({ type: 'updateSettings', settings: { theme: next } });
  });

  // Filter input
  const filterInput = document.getElementById('filter');
  filterInput.addEventListener('input', () => {
    filterQ = filterInput.value.trim().toLowerCase();
    selected.clear();
    renderTabRows();
    renderBulkBar();
  });

  // Select all
  document.getElementById('btn-select-all').addEventListener('click', () => {
    const visible = visibleTabs();
    if (selected.size === visible.length) selected.clear();
    else visible.forEach(t => selected.add(t.id));
    renderTabRows();
    renderBulkBar();
  });

  // Group By
  document.getElementById('groupby-ctrl').addEventListener('click', e => {
    const btn = e.target.closest('[data-group]');
    if (!btn) return;
    groupBy = btn.dataset.group;
    collapsedGroups.clear();
    document.querySelectorAll('#groupby-ctrl .seg-opt').forEach(el => {
      el.classList.toggle('active',   el === btn);
      el.classList.toggle('inactive', el !== btn);
    });
    renderTabRows();
  });

  // Bulk actions
  document.getElementById('bulk-clear').addEventListener('click', () => {
    selected.clear(); renderTabRows(); renderBulkBar();
  });
  document.getElementById('bulk-close-btn').addEventListener('click', bulkClose);
  document.getElementById('bulk-remove').addEventListener('click', bulkRemove);
  document.getElementById('bulk-move').addEventListener('click', showMoveMenu);
  document.getElementById('bulk-merge-windows').addEventListener('click', bulkMergeWindows);

  // Merge duplicates / close safely
  document.getElementById('btn-merge-dupes').addEventListener('click', mergeDuplicates);
  document.getElementById('btn-close-safely').addEventListener('click', closeSafely);

  // Nav: layouts + stats + settings
  document.getElementById('nav-layouts').addEventListener('click', () => setView('layouts'));
  document.getElementById('nav-stats').addEventListener('click', () => setView('stats'));
  document.getElementById('nav-settings-link').addEventListener('click', () => setView('settings'));

  // Pre-fill only version + browser string — never tab data, projects, or settings.
  document.getElementById('nav-feedback').href = 'https://github.com/kingspp/tabosaurus/issues/new?' + new URLSearchParams({
    labels: 'bug',
    body: `**What happened?**\n\n\n**What did you expect?**\n\n\n**Steps to reproduce**\n1. \n\n---\nTabosaurus ${chrome.runtime.getManifest().version} · ${navigator.userAgent}`,
  });

  // New project
  document.getElementById('btn-new-project').addEventListener('click', showNewProjForm);
  document.getElementById('new-proj-confirm').addEventListener('click', confirmNewProj);
  document.getElementById('new-proj-cancel').addEventListener('click', hideNewProjForm);
  document.getElementById('new-proj-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') confirmNewProj();
    if (e.key === 'Escape') hideNewProjForm();
  });

  // Close popups on outside click
  document.addEventListener('click', e => {
    if (moveMenuOpen && !document.getElementById('move-menu').contains(e.target)) hideMoveMenu();
    if (projMenuOpen && !document.getElementById('proj-menu').contains(e.target))  hideProjMenu();
    if (colorPickOpen && !document.getElementById('color-picker').contains(e.target)) hideColorPicker();
  });
}

// ─── New project form ─────────────────────────────────────────────────────────

function showNewProjForm() {
  document.getElementById('new-proj-form').classList.remove('hidden');
  document.getElementById('btn-new-project').classList.add('hidden');
  document.getElementById('new-proj-input').value = '';
  document.getElementById('new-proj-input').focus();
}

function hideNewProjForm() {
  document.getElementById('new-proj-form').classList.add('hidden');
  document.getElementById('btn-new-project').classList.remove('hidden');
}

async function confirmNewProj() {
  const name = document.getElementById('new-proj-input').value.trim();
  if (!name) return;
  await chrome.runtime.sendMessage({ type: 'createProject', name });
  hideNewProjForm();
}

// ─── Project context menu ─────────────────────────────────────────────────────

function showProjMenu(e, projId) {
  e.stopPropagation();
  const menu = document.getElementById('proj-menu');
  menu.innerHTML = '';

  const proj = state.projects[projId];
  if (!proj) return;

  const items = [];
  if (projId !== 'inbox') {
    items.push({ label: '✎  Rename',  action: () => startRename(projId, proj.name) });
    items.push({ label: '◉  Recolor', action: () => { hideProjMenu(); showColorPicker(e, projId); } });
    items.push({ label: '📦  Park',    action: () => { hideProjMenu(); parkProject(projId); } });
    items.push({
      label: proj.sensitive ? '🔓  Unmark sensitive' : '🔒  Mark as sensitive',
      action: () => { hideProjMenu(); chrome.runtime.sendMessage({ type: 'setProjectSensitive', projectId: projId, sensitive: !proj.sensitive }); },
    });
    items.push({ label: '⊘  Delete',  danger: true, action: () => { hideProjMenu(); deleteProject(projId); } });
  } else {
    items.push({ label: '✎  Rename',  action: () => startRename(projId, proj.name) });
    items.push({ label: '◉  Recolor', action: () => { hideProjMenu(); showColorPicker(e, projId); } });
  }

  for (const it of items) {
    const el = document.createElement('div');
    el.className = `move-menu-item${it.danger ? ' danger' : ''}`;
    el.textContent = it.label;
    if (it.danger) el.style.color = 'var(--danger)';
    el.addEventListener('click', it.action);
    menu.appendChild(el);
  }

  const rect = e.currentTarget.getBoundingClientRect();
  menu.style.left = rect.right + 'px';
  menu.style.top  = rect.top + 'px';
  menu.classList.remove('hidden');
  projMenuOpen = true;
}

function hideProjMenu() {
  document.getElementById('proj-menu').classList.add('hidden');
  projMenuOpen = false;
}

function startRename(projId, currentName) {
  hideProjMenu();
  // Find the name span in the sidebar and make it editable
  const nameEl = document.querySelector(`[data-proj-id="${projId}"] .proj-name`);
  if (!nameEl) return;
  nameEl.contentEditable = 'true';
  nameEl.focus();
  // Select all text
  const range = document.createRange();
  range.selectNodeContents(nameEl);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);

  const commit = async () => {
    nameEl.contentEditable = 'false';
    const newName = nameEl.textContent.trim();
    if (newName && newName !== currentName) {
      await chrome.runtime.sendMessage({ type: 'renameProject', projectId: projId, name: newName });
    } else {
      nameEl.textContent = currentName; // reset if blank/unchanged
    }
  };
  nameEl.addEventListener('blur', commit, { once: true });
  nameEl.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); nameEl.blur(); }
    if (e.key === 'Escape') { nameEl.textContent = currentName; nameEl.blur(); }
  }, { once: true });
}

async function deleteProject(projId) {
  const proj = state.projects[projId];
  if (!proj) return;
  const tabCount = tabsOf(projId).length;
  const msg = tabCount > 0
    ? `Delete project "${proj.name}"? Its ${tabCount} tab${tabCount !== 1 ? 's' : ''} will be moved to Inbox.`
    : `Delete project "${proj.name}"?`;
  if (!confirm(msg)) return;
  await chrome.runtime.sendMessage({ type: 'deleteProject', projectId: projId });
  if (activeView === projId) setView('inbox');
}

async function parkProject(projId) {
  await chrome.runtime.sendMessage({ type: 'parkProject', projectId: projId });
}

// ─── Color picker ─────────────────────────────────────────────────────────────

function showColorPicker(e, projId) {
  const picker = document.getElementById('color-picker');
  picker.innerHTML = '';
  const current = state.projects[projId]?.color;
  for (const color of PROJECT_COLORS) {
    const sw = document.createElement('div');
    sw.className = `color-swatch${color === current ? ' active' : ''}`;
    sw.style.background = color;
    sw.addEventListener('click', async () => {
      await chrome.runtime.sendMessage({ type: 'recolorProject', projectId: projId, color });
      hideColorPicker();
    });
    picker.appendChild(sw);
  }
  // Position near the triggering element
  const rect = e.currentTarget.getBoundingClientRect();
  picker.style.left = (rect.right + 6) + 'px';
  picker.style.top  = rect.top + 'px';
  picker.classList.remove('hidden');
  colorPickOpen = true;
}

function hideColorPicker() {
  document.getElementById('color-picker').classList.add('hidden');
  colorPickOpen = false;
}

// ─── Full render ──────────────────────────────────────────────────────────────

function render() {
  if (!state) return;
  // Share mode: leave a sensitive project's view so its name isn't in the header.
  if (state.shareMode?.on && state.projects[activeView]?.sensitive) activeView = 'inbox';
  renderSidebar();
  renderMainHeader();
  renderTabRows();
  renderBulkBar();
  renderStatusBar();

  if (activeView === 'layouts')  renderLayoutsView();
  if (activeView === 'stats')    renderStatsView(false);
  if (activeView === 'settings') renderSettingsView();

  const isProject = !!state.projects[activeView];
  document.getElementById('tab-rows').classList.toggle('hidden', !isProject);
  document.getElementById('stats-view').classList.toggle('hidden', activeView !== 'stats');
  document.getElementById('layouts-view').classList.toggle('hidden', activeView !== 'layouts');
  document.getElementById('settings-view').classList.toggle('hidden', activeView !== 'settings');
  document.getElementById('main-header').classList.toggle('hidden', activeView === 'settings' || activeView === 'stats');
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────

function renderSidebar() {
  const list = document.getElementById('proj-list');
  list.innerHTML = '';
  for (const projId of state.projectOrder) {
    const proj = state.projects[projId];
    if (!proj) continue;
    if (state.shareMode?.on && proj.sensitive) continue;
    const tabs = tabsOf(projId);
    const isActive = activeView === projId;

    const item = document.createElement('div');
    item.className = `nav-item-proj${isActive ? ' active' : ''}`;
    item.dataset.projId = projId;

    const dot = document.createElement('span');
    dot.className = 'nav-dot';
    dot.style.background = proj.color;

    const name = document.createElement('span');
    name.className = 'proj-name';
    name.textContent = proj.name;
    name.style.flex = '1';
    name.style.minWidth = '0';
    name.style.overflow = 'hidden';
    name.style.textOverflow = 'ellipsis';
    name.style.whiteSpace = 'nowrap';
    if (proj.sensitive) name.textContent = '🔒 ' + proj.name;

    const badge = document.createElement('span');
    badge.className = projId === 'inbox' ? 'nav-badge accent' : 'nav-badge';
    badge.textContent = String(tabs.length);

    const menuBtn = document.createElement('button');
    menuBtn.className = 'proj-menu-btn';
    menuBtn.title = 'Project options';
    menuBtn.textContent = '•••';
    menuBtn.addEventListener('click', e => showProjMenu(e, projId));

    item.appendChild(dot);
    item.appendChild(name);
    if (tabs.length) item.appendChild(badge);
    item.appendChild(menuBtn);

    item.addEventListener('click', () => setView(projId));

    // ── Drop target ─────────────────────────────────────────────────────────
    item.addEventListener('dragover', e => {
      if (!dragTabIds.length) return;
      e.preventDefault();
      item.classList.add('drop-over');
    });
    item.addEventListener('dragleave', () => item.classList.remove('drop-over'));
    item.addEventListener('drop', e => {
      e.preventDefault();
      item.classList.remove('drop-over');
      if (dragTabIds.length) {
        chrome.runtime.sendMessage({ type: 'assignTabs', tabEntryIds: dragTabIds, toProjectId: projId });
        selected.clear();
      }
    });

    list.appendChild(item);

    if (projId === 'inbox') {
      const div = document.createElement('div');
      div.className = 'nav-divider';
      list.appendChild(div);
    }
  }

  document.getElementById('nav-layouts').classList.toggle('active', activeView === 'layouts');
  document.getElementById('nav-stats').classList.toggle('active', activeView === 'stats');
  document.getElementById('nav-settings-link').classList.toggle('active', activeView === 'settings');
}

// ─── Main header ─────────────────────────────────────────────────────────────

function renderMainHeader() {
  const proj = state.projects[activeView];
  const titleEl = document.getElementById('view-title');
  const countEl = document.getElementById('view-count');
  if (proj) {
    titleEl.textContent = proj.name;
    const t = tabsOf(activeView);
    countEl.textContent = `${t.length} tab${t.length !== 1 ? 's' : ''}`;
  } else {
    titleEl.textContent = activeView === 'layouts' ? 'Window Layouts' : '';
    countEl.textContent = '';
  }
  if (!filterQ) document.getElementById('filter').value = '';
}

// ─── Kind inference ───────────────────────────────────────────────────────────

const KIND_RULES = [
  { kind: 'pr',        label: 'Pull Request',  test: t => /github\.com\/.+\/pull\/\d|gitlab\.com\/.+\/-\/merge_requests|bitbucket\.org\/.+\/pull-requests/.test(t.url) },
  { kind: 'issue',     label: 'Issue',         test: t => /github\.com\/.+\/issues\/\d|gitlab\.com\/.+\/-\/issues|linear\.app\/issue/.test(t.url) },
  { kind: 'notebook',  label: 'Notebook',      test: t => /\.ipynb|jupyter|colab\.research\.google|databricks|kaggle\.com\/code|deepnote\.com|observablehq\.com/.test(t.url) },
  { kind: 'console',   label: 'Console',       test: t => /console\.aws|console\.cloud\.google|portal\.azure|cloud\.digitalocean|vercel\.com\/dashboard|netlify\.app|heroku\.com\/apps|fly\.io|render\.com/.test(t.url) },
  { kind: 'chat',      label: 'Chat',          test: t => /slack\.com\/|discord\.com\/|teams\.microsoft\.com|chat\.openai|anthropic\.com|claude\.ai|gemini\.google/.test(t.url) },
  { kind: 'mail',      label: 'Mail',          test: t => /mail\.google\.com|outlook\.com|mail\.yahoo|fastmail|hey\.com/.test(t.url) },
  { kind: 'doc',       label: 'Doc',           test: t => /docs\.google\.com|notion\.so|confluence|coda\.io|quip\.com|paper\.dropbox|dropbox\.com\/scl|sharepoint\.com/.test(t.url) },
  { kind: 'dashboard', label: 'Dashboard',     test: t => /analytics|grafana|datadog|new-relic|mixpanel|amplitude|looker|tableau|metabase|superset/.test(t.url) },
];

function inferKind(tab) {
  for (const rule of KIND_RULES) {
    if (rule.test(tab)) return rule;
  }
  return { kind: 'other', label: 'Other' };
}

// ─── Tab rows ─────────────────────────────────────────────────────────────────

function visibleTabs() {
  const tabs = tabsOf(activeView);
  if (!filterQ) return tabs;
  return tabs.filter(t => (t.title + ' ' + t.url).toLowerCase().includes(filterQ));
}

function renderTabRows() {
  const proj = state.projects[activeView];
  if (!proj) return;

  const container = document.getElementById('tab-rows');
  container.innerHTML = '';
  const tabs = visibleTabs();

  if (tabs.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'padding:32px 14px;text-align:center;color:var(--text-muted);font-size:13px;';
    empty.textContent = filterQ
      ? `No tabs match "${filterQ}"`
      : activeView === 'inbox'
        ? 'Inbox is empty — all tabs are filed into projects.'
        : 'No tabs in this project yet.';
    container.appendChild(empty);
    return;
  }

  if (groupBy === 'none') {
    for (const tab of tabs) container.appendChild(buildTabRow(tab));
    return;
  }

  // Group the tabs
  const groups = buildGroups(tabs, groupBy);
  for (const [groupName, groupTabs] of groups) {
    const collapseKey = `${groupBy}:${groupName}`;
    const isCollapsed = collapsedGroups.has(collapseKey);

    const groupIds = groupTabs.map(t => t.id);
    const selCount = groupIds.filter(id => selected.has(id)).length;
    const allSel   = selCount === groupIds.length && groupIds.length > 0;
    const someSel  = selCount > 0 && !allSel;

    // Group header
    const hdr = document.createElement('div');
    hdr.className = 'group-header';
    hdr.style.cursor = 'pointer';

    // Collapse chevron
    const chevron = document.createElement('span');
    chevron.className = `group-chevron${isCollapsed ? ' collapsed' : ''}`;
    chevron.innerHTML = `<svg viewBox="0 0 10 10" width="10" height="10"><path d="M2 3.5 L5 6.5 L8 3.5" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    chevron.title = isCollapsed ? 'Expand group' : 'Collapse group';
    hdr.appendChild(chevron);

    // Group checkbox
    const chk = document.createElement('div');
    chk.className = `group-check${allSel ? ' checked' : someSel ? ' partial' : ''}`;
    chk.innerHTML = allSel ? '✓' : someSel ? '−' : '';
    chk.title = allSel ? 'Deselect group' : 'Select all in group';
    chk.addEventListener('click', e => {
      e.stopPropagation();
      if (allSel) groupIds.forEach(id => selected.delete(id));
      else        groupIds.forEach(id => selected.add(id));
      renderTabRows();
      renderBulkBar();
    });
    hdr.appendChild(chk);

    const nameSpan = document.createElement('span');
    nameSpan.textContent = groupName;
    hdr.appendChild(nameSpan);

    const countSpan = document.createElement('span');
    countSpan.className = 'group-header-count';
    countSpan.textContent = groupTabs.length;
    hdr.appendChild(countSpan);

    const line = document.createElement('div');
    line.className = 'group-header-line';
    hdr.appendChild(line);

    // Toggle collapse on header click
    hdr.addEventListener('click', () => {
      if (collapsedGroups.has(collapseKey)) collapsedGroups.delete(collapseKey);
      else collapsedGroups.add(collapseKey);
      renderTabRows();
    });

    container.appendChild(hdr);
    if (!isCollapsed) {
      for (const tab of groupTabs) container.appendChild(buildTabRow(tab));
    }
  }
}

function buildGroups(tabs, by) {
  // Pre-compute window ID → label map for consistent numbering
  let windowLabelMap = null;
  if (by === 'window') {
    const winIds = [...new Set(
      tabs.filter(t => t.liveTabId !== null && t.liveWindowId !== null)
          .map(t => t.liveWindowId)
    )].sort((a, b) => a - b);
    windowLabelMap = new Map(winIds.map((id, i) => [id, `Window ${i + 1}`]));
  }

  const map = new Map();
  for (const tab of tabs) {
    let key;
    if (by === 'kind') {
      key = inferKind(tab).label;
    } else if (by === 'domain') {
      try { key = new URL(tab.url).hostname.replace(/^www\./, ''); } catch { key = 'Unknown'; }
    } else if (by === 'date') {
      key = dateGroup(tab.lastActiveAt ?? tab.addedAt);
    } else if (by === 'name') {
      key = (tab.title || '?').charAt(0).toUpperCase();
    } else if (by === 'window') {
      key = (tab.liveTabId !== null && tab.liveWindowId !== null)
        ? (windowLabelMap.get(tab.liveWindowId) ?? 'Window ?')
        : 'Saved';
    } else if (by === 'opens') {
      key = opensGroup(urlFrequency(tab.url));
    } else {
      key = '—';
    }
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(tab);
  }
  // Sort within groups: live tabs first, then by lastActiveAt desc
  for (const arr of map.values()) {
    arr.sort((a, b) => {
      const aLive = a.liveTabId !== null ? 1 : 0;
      const bLive = b.liveTabId !== null ? 1 : 0;
      if (bLive !== aLive) return bLive - aLive;
      return (b.lastActiveAt ?? b.addedAt) - (a.lastActiveAt ?? a.addedAt);
    });
  }
  // Sort groups
  if (by === 'date') {
    const order = ['Today','Yesterday','Last Week','Last Month','Older'];
    return [...map.entries()].sort(([a], [b]) => {
      const ai = order.indexOf(a), bi = order.indexOf(b);
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    });
  }
  if (by === 'window') {
    // Windows sorted naturally (Window 1, Window 2…), Saved last
    return [...map.entries()].sort(([a], [b]) => {
      if (a === 'Saved') return 1;
      if (b === 'Saved') return -1;
      return a.localeCompare(b, undefined, { numeric: true });
    });
  }
  if (by === 'opens') {
    const order = ['Opened once', 'Opened 2-3×', 'Opened 4-9×', 'Opened 10+×'];
    return [...map.entries()].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function dateGroup(ts) {
  if (!ts) return 'Older';
  const now  = Date.now();
  const diff = now - ts;
  if (diff < 86400000)           return 'Today';
  if (diff < 2 * 86400000)       return 'Yesterday';
  if (diff < 7 * 86400000)       return 'Last Week';
  if (diff < 30 * 86400000)      return 'Last Month';
  return 'Older';
}

function opensGroup(n) {
  if (n <= 1) return 'Opened once';
  if (n <= 3) return 'Opened 2-3×';
  if (n <= 9) return 'Opened 4-9×';
  return 'Opened 10+×';
}

// Mirrors background.js's normUrl — kept in sync with urlStats keys there.
function normUrl(u) {
  try {
    const x = new URL(u);
    x.hash = '';
    const p = x.pathname.replace(/\/+$/, '');
    return x.origin + p + x.search;
  } catch { return u || ''; }
}

function urlFrequency(url) {
  const s = state.urlStats?.[normUrl(url)];
  return s ? s.count : 0;
}

function buildTabRow(tab) {
  const isSel  = selected.has(tab.id);
  const isLive = tab.liveTabId !== null;
  const kind   = groupBy !== 'kind' ? inferKind(tab) : null; // only show tag when not already grouped by kind

  const row = document.createElement('div');
  row.className = `tab-row${isSel ? ' selected' : ''}`;
  row.draggable = true;

  row.addEventListener('dragstart', e => {
    row.classList.add('dragging');
    dragTabIds = selected.has(tab.id) && selected.size > 1
      ? [...selected]
      : [tab.id];
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragTabIds.join(','));
  });
  row.addEventListener('dragend', () => {
    row.classList.remove('dragging');
    dragTabIds = [];
  });

  // Checkbox
  const check = document.createElement('div');
  check.className = `row-check${isSel ? ' checked' : ''}`;
  check.innerHTML = isSel ? '✓' : '';
  check.addEventListener('click', e => { e.stopPropagation(); toggleSelect(tab.id); });

  // Favicon
  const fav = buildFavicon(tab);

  // Body
  const body = document.createElement('div');
  body.className = 'row-body';
  const titleEl = document.createElement('div');
  titleEl.className = 'row-title';
  titleEl.textContent = tab.title || tab.url || '(no title)';
  const urlEl = document.createElement('div');
  urlEl.className = 'row-url';
  urlEl.textContent = shortUrl(tab.url);
  body.appendChild(titleEl);
  body.appendChild(urlEl);

  // Kind tag (shown unless grouping by kind)
  if (kind && kind.kind !== 'other') {
    const tag = document.createElement('span');
    tag.className = `kind-tag ${kind.kind}`;
    tag.textContent = kind.label;
    row.appendChild(check);
    row.appendChild(fav);
    row.appendChild(body);
    row.appendChild(tag);
  } else {
    row.appendChild(check);
    row.appendChild(fav);
    row.appendChild(body);
  }

  // Live dot
  const dot = document.createElement('span');
  dot.className = 'row-live-dot';
  dot.style.background = isLive ? 'var(--green)' : 'var(--text-muted)';
  dot.title = isLive ? 'Open in browser' : 'Saved (not open)';

  // Age
  const age = document.createElement('span');
  age.className = 'row-age';
  age.textContent = timeAgo(tab.lastActiveAt ?? tab.addedAt);

  // Open count
  const opens = document.createElement('span');
  opens.className = 'row-count';
  const openCount = urlFrequency(tab.url);
  opens.textContent = `×${openCount}`;
  opens.title = `Opened ${openCount} time${openCount === 1 ? '' : 's'}`;

  // Actions
  const actions = document.createElement('div');
  actions.className = 'row-actions';

  const openBtn = document.createElement('button');
  openBtn.className = 'row-act-btn';
  openBtn.title     = isLive ? 'Jump to tab' : 'Open tab';
  openBtn.innerHTML = isLive ? '↗' : '▶';
  openBtn.addEventListener('click', e => { e.stopPropagation(); focusTab(tab.id); });

  const closeBtn = document.createElement('button');
  closeBtn.className = `row-act-btn${isLive ? ' danger' : ''}`;
  closeBtn.title     = isLive ? 'Close tab' : 'Remove entry';
  closeBtn.innerHTML = '×';
  closeBtn.addEventListener('click', e => {
    e.stopPropagation();
    if (isLive) chrome.runtime.sendMessage({ type: 'closeTab', tabEntryId: tab.id });
    else chrome.runtime.sendMessage({ type: 'removeTabEntries', tabEntryIds: [tab.id] });
  });

  actions.appendChild(openBtn);
  actions.appendChild(closeBtn);

  row.appendChild(dot);
  row.appendChild(opens);
  row.appendChild(age);
  row.appendChild(actions);

  row.addEventListener('click',    () => toggleSelect(tab.id));
  row.addEventListener('dblclick', e => { e.preventDefault(); selected.clear(); focusTab(tab.id); });
  return row;
}

// Serve favicons from Chrome's local cache (needs the "favicon" permission) instead of
// re-fetching tab.favIconUrl from the site: no network, no console errors for dead hosts.
function localFaviconSrc(tab) {
  if (!tab.favIconUrl) return '';
  if (tab.favIconUrl.startsWith('data:')) return tab.favIconUrl;
  if (!tab.favIconUrl.startsWith('https://') || !tab.url) return '';
  return chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(tab.url)}&size=32`);
}

function buildFavicon(tab) {
  const wrap = document.createElement('div');
  wrap.className = 'row-fav';
  const src = localFaviconSrc(tab);
  if (src) {
    wrap.style.background = 'rgba(255,255,255,0.06)';
    const img = document.createElement('img');
    img.className = 'row-fav-img';
    img.src = src;
    img.onerror = () => {
      wrap.style.background = tab.cb || 'rgba(255,255,255,0.08)';
      wrap.style.color       = tab.cf || '#c9cace';
      wrap.textContent = tab.letter || '?';
    };
    wrap.appendChild(img);
  } else {
    wrap.style.background = tab.cb || 'rgba(255,255,255,0.08)';
    wrap.style.color       = tab.cf || '#c9cace';
    wrap.textContent = tab.letter || '?';
  }
  return wrap;
}

// ─── Bulk bar ─────────────────────────────────────────────────────────────────

function renderBulkBar() {
  const bar = document.getElementById('bulk-bar');
  const cnt = document.getElementById('bulk-count');
  bar.classList.toggle('hidden', selected.size === 0);
  cnt.textContent = `${selected.size} selected`;

  // "Merge windows" only makes sense when the selection spans 2+ live windows.
  const mw = document.getElementById('bulk-merge-windows');
  if (mw) {
    const winCount = selectedWindowIds().length;
    mw.disabled = winCount < 2;
    mw.style.opacity = winCount < 2 ? '0.4' : '';
    mw.style.cursor  = winCount < 2 ? 'not-allowed' : 'pointer';
    mw.textContent = winCount >= 2 ? `Merge ${winCount} windows` : 'Merge windows';
  }
}

function toggleSelect(id) {
  if (selected.has(id)) selected.delete(id);
  else selected.add(id);
  renderTabRows();
  renderBulkBar();
}

async function bulkClose() {
  if (!selected.size) return;
  const confirm = state.settings?.confirmBulkClose !== false;
  if (confirm && !window.confirm(`Close ${selected.size} live tab${selected.size > 1 ? 's' : ''}?`)) return;
  await chrome.runtime.sendMessage({ type: 'bulkCloseTabs', tabEntryIds: [...selected] });
  selected.clear();
}

async function bulkRemove() {
  if (!selected.size) return;
  if (!window.confirm(`Permanently remove ${selected.size} entry${selected.size > 1 ? 's' : ''} from all projects?`)) return;
  await chrome.runtime.sendMessage({ type: 'removeTabEntries', tabEntryIds: [...selected] });
  selected.clear();
}

function showMoveMenu(e) {
  const menu = document.getElementById('move-menu');
  menu.innerHTML = '';
  for (const projId of state.projectOrder) {
    if (projId === activeView) continue;
    const proj = state.projects[projId];
    if (!proj) continue;
    if (state.shareMode?.on && proj.sensitive) continue;
    const item = document.createElement('div');
    item.className = 'move-menu-item';
    const dot = document.createElement('span');
    dot.className = 'move-dot'; dot.style.background = proj.color;
    const name = document.createElement('span'); name.textContent = proj.name;
    item.appendChild(dot); item.appendChild(name);
    item.addEventListener('click', () => { hideMoveMenu(); bulkAssign(projId); });
    menu.appendChild(item);
  }
  const rect = e.currentTarget.getBoundingClientRect();
  menu.style.left = rect.left + 'px';
  menu.style.top  = (rect.bottom + 6) + 'px';
  menu.classList.remove('hidden');
  moveMenuOpen = true;
}

function hideMoveMenu() {
  document.getElementById('move-menu').classList.add('hidden');
  moveMenuOpen = false;
}

async function bulkAssign(toProjectId) {
  if (!selected.size) return;
  await chrome.runtime.sendMessage({ type: 'assignTabs', tabEntryIds: [...selected], toProjectId });
  selected.clear();
}

// Distinct live windows spanned by the current selection (saved tabs have no window).
function selectedWindowIds() {
  const ids = new Set();
  for (const id of selected) {
    const t = state.tabs[id];
    if (t && t.liveTabId !== null && t.liveWindowId != null) ids.add(t.liveWindowId);
  }
  return [...ids];
}

async function bulkMergeWindows() {
  const windowIds = selectedWindowIds();
  if (windowIds.length < 2) {
    alert('Select tabs from at least two different windows to merge them.');
    return;
  }
  const resp = await chrome.runtime.sendMessage({ type: 'mergeWindows', windowIds });
  selected.clear();
  if (resp?.ok && resp.merged > 0) {
    const s = document.getElementById('status-text');
    if (s) {
      s.innerHTML = `<span style="color:var(--green)">✓</span> Merged ${windowIds.length} windows into one`;
      setTimeout(renderStatusBar, 3000);
    }
  }
}

// ─── Stats view ───────────────────────────────────────────────────────────────

function renderStatsView(showRefreshBtn = false) {
  const view = document.getElementById('stats-view');
  view.innerHTML = '';

  const tabs      = Object.values(state.tabs);
  const live      = tabs.filter(t => t.liveTabId !== null);
  const saved     = tabs.filter(t => t.liveTabId === null);
  const stats     = state.stats || { totalMerged: 0, mergeEvents: [] };
  const totalTabs = tabs.length;
  const liveCount = live.length;
  const savedCount = saved.length;

  // ── helpers ──────────────────────────────────────────────────────────────────
  function statsCard(title) {
    const card = document.createElement('div');
    card.className = 'stats-card';
    if (title) {
      const hdr = document.createElement('div');
      hdr.className = 'stats-card-title';
      hdr.textContent = title;
      card.appendChild(hdr);
    }
    return card;
  }

  function fmtMs(ms) {
    if (!ms || ms < 0) return '—';
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  }

  function fmtTimeSaved(ms) {
    if (!ms || ms <= 0) return null;
    const s = Math.round(ms / 1000);
    if (s < 60)   return `${s}s`;
    if (s < 3600) return `${Math.floor(s/60)}m ${s%60}s`;
    return `${Math.floor(s/3600)}h ${Math.floor((s%3600)/60)}m`;
  }

  function fmtBytes(mb) {
    if (mb >= 1024) return `${(mb/1024).toFixed(1)} GB`;
    return `${Math.round(mb)} MB`;
  }

  function oldestAddedAt() {
    let oldest = Date.now();
    for (const t of tabs) if (t.addedAt && t.addedAt < oldest) oldest = t.addedAt;
    return oldest;
  }

  // ── 1. Impact headline ────────────────────────────────────────────────────────
  const ramFreedMB    = savedCount * 80;
  const daysSince     = Math.max(1, Math.round((Date.now() - oldestAddedAt()) / 86400000));

  // Total time saved from load timing
  let totalTimeSavedMs = 0;
  for (const t of tabs) {
    if (t.firstLoadMs && t.restoreLoadMs && t.restoreCount > 0) {
      const savedPerRestore = Math.max(0, t.firstLoadMs - t.restoreLoadMs);
      totalTimeSavedMs += savedPerRestore * t.restoreCount;
    }
  }

  const headline = statsCard(null);
  headline.className = 'stats-card stats-headline';

  const hlTop = document.createElement('div');
  hlTop.className = 'stats-hl-toprow';
  const hlTimeSaved = document.createElement('div');
  hlTimeSaved.className = 'stats-hl-time-saved';
  if (totalTimeSavedMs > 0) {
    hlTimeSaved.innerHTML = `<span class="stats-hl-time-num">~${fmtTimeSaved(totalTimeSavedMs)}</span><span class="stats-hl-time-lbl"> load time saved</span>`;
  } else {
    hlTimeSaved.innerHTML = `<span class="stats-hl-time-num muted">—</span><span class="stats-hl-time-lbl"> load time saved <span class="stats-hl-time-hint">(builds as you restore tabs)</span></span>`;
  }
  hlTop.appendChild(hlTimeSaved);
  if (showRefreshBtn) {
    const refreshBtn = document.createElement('button');
    refreshBtn.className = 'stats-refresh-btn';
    refreshBtn.title = 'Refresh stats';
    refreshBtn.textContent = '↻';
    refreshBtn.addEventListener('click', refreshStats);
    hlTop.appendChild(refreshBtn);
  }
  headline.appendChild(hlTop);

  const hlBody = document.createElement('div');
  hlBody.innerHTML = `
    <div class="stats-hl-cols">
      <div class="stats-hl-side">
        <div class="stats-hl-label">Without Tabosaurus</div>
        <div class="stats-hl-num danger">${totalTabs}</div>
        <div class="stats-hl-desc">tabs open at once</div>
      </div>
      <div class="stats-hl-arrow">→</div>
      <div class="stats-hl-side">
        <div class="stats-hl-label">With Tabosaurus</div>
        <div class="stats-hl-num accent">${liveCount} <span class="stats-hl-saved">+ ${savedCount} saved</span></div>
        <div class="stats-hl-desc">tabs actually open</div>
      </div>
    </div>
    <div class="stats-hl-sub">
      <span class="stats-hl-chip">~${fmtBytes(ramFreedMB)} freed</span>
      <span class="stats-hl-chip">${Number(stats.totalMerged) || 0} dupes crushed</span>
      <span class="stats-hl-chip">Tracking ${daysSince} day${daysSince !== 1 ? 's' : ''}</span>
    </div>`;
  headline.appendChild(hlBody);
  view.appendChild(headline);

  // ── 2. Activity bar chart ─────────────────────────────────────────────────────
  const chartCard = statsCard('Tab activity');
  const chartTop  = document.createElement('div');
  chartTop.className = 'stats-chart-top';

  const chartTitle = document.createElement('span');
  chartTitle.className = 'stats-section-subtitle';
  chartTitle.textContent = 'Tabs added per period — saved vs still open';
  chartTop.appendChild(chartTitle);

  const periodCtrl = document.createElement('div');
  periodCtrl.className = 'stats-period-ctrl';
  for (const [key, label] of [['day','Day'],['week','Week'],['month','Month']]) {
    const btn = document.createElement('button');
    btn.className = `stats-period-btn${statsPeriod === key ? ' active' : ''}`;
    btn.textContent = label;
    btn.addEventListener('click', () => { statsPeriod = key; renderStatsView(true); });
    periodCtrl.appendChild(btn);
  }
  chartTop.appendChild(periodCtrl);
  chartCard.appendChild(chartTop);

  // Build buckets
  const now = Date.now();
  let buckets, labelFn, bucketFn;
  if (statsPeriod === 'day') {
    const N = 30;
    buckets = Array.from({ length: N }, (_, i) => {
      const d = new Date(now - (N - 1 - i) * 86400000);
      return { key: `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`, label: d.toLocaleDateString('en', { month:'short', day:'numeric' }), saved: 0, open: 0 };
    });
    bucketFn = ts => {
      const d = new Date(ts);
      return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    };
  } else if (statsPeriod === 'week') {
    const N = 12;
    buckets = Array.from({ length: N }, (_, i) => {
      const start = now - (N - 1 - i) * 7 * 86400000;
      const d = new Date(start);
      return { key: `${d.getFullYear()}-W${Math.floor(start / (7*86400000))}`, label: d.toLocaleDateString('en', { month:'short', day:'numeric' }), saved: 0, open: 0, merges: 0 };
    });
    bucketFn = ts => {
      const d = new Date(ts);
      return `${d.getFullYear()}-W${Math.floor(ts / (7*86400000))}`;
    };
  } else {
    const N = 12;
    buckets = Array.from({ length: N }, (_, i) => {
      const d = new Date(now);
      d.setMonth(d.getMonth() - (N - 1 - i));
      return { key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleDateString('en', { month:'short', year:'2-digit' }), saved: 0, open: 0, merges: 0 };
    });
    bucketFn = ts => {
      const d = new Date(ts);
      return `${d.getFullYear()}-${d.getMonth()}`;
    };
  }

  const bucketMap = new Map(buckets.map(b => [b.key, b]));
  for (const t of tabs) {
    if (!t.addedAt) continue;
    const key = bucketFn(t.addedAt);
    const b = bucketMap.get(key);
    if (!b) continue;
    if (t.liveTabId !== null) b.open = (b.open || 0) + 1;
    else                      b.saved = (b.saved || 0) + 1;
  }
  // Overlay merge events
  for (const ev of (stats.mergeEvents || [])) {
    const key = bucketFn(ev.at);
    const b = bucketMap.get(key);
    if (b) b.merges = (b.merges || 0) + ev.count;
  }

  const maxBar = Math.max(1, ...buckets.map(b => (b.saved || 0) + (b.open || 0)));

  const chart = document.createElement('div');
  chart.className = 'stats-chart';
  for (const b of buckets) {
    const total  = (b.saved || 0) + (b.open || 0);
    const pct    = total / maxBar;
    const col    = document.createElement('div');
    col.className = 'stats-chart-col';
    const barWrap = document.createElement('div');
    barWrap.className = 'stats-chart-bar-wrap';
    if (total > 0) {
      const bar = document.createElement('div');
      bar.className = 'stats-chart-bar';
      bar.style.height = `${Math.max(2, Math.round(pct * 100))}%`;
      const savedFill = document.createElement('div');
      savedFill.className = 'stats-bar-saved';
      savedFill.style.flex = String(b.saved || 0);
      const openFill = document.createElement('div');
      openFill.className = 'stats-bar-open';
      openFill.style.flex = String(b.open || 0);
      bar.appendChild(savedFill);
      bar.appendChild(openFill);
      barWrap.appendChild(bar);
      if (b.merges) {
        const dot = document.createElement('div');
        dot.className = 'stats-bar-merge-dot';
        dot.title = `${b.merges} dupes merged`;
        barWrap.appendChild(dot);
      }
    }
    const lbl = document.createElement('div');
    lbl.className = 'stats-chart-label';
    // Show fewer labels to avoid crowding
    const showLabel = statsPeriod === 'month' || (statsPeriod === 'week') ||
      (statsPeriod === 'day' && buckets.indexOf(b) % 5 === 0);
    lbl.textContent = showLabel ? b.label : '';
    col.appendChild(barWrap);
    col.appendChild(lbl);
    chart.appendChild(col);
  }
  chartCard.appendChild(chart);

  const legend = document.createElement('div');
  legend.className = 'stats-chart-legend';
  legend.innerHTML = `
    <span class="stats-legend-dot saved"></span><span>Saved</span>
    <span class="stats-legend-dot open"></span><span>Still open</span>
    <span class="stats-legend-dot merge"></span><span>Duplicates merged</span>`;
  chartCard.appendChild(legend);
  view.appendChild(chartCard);

  // ── 3. Load time leaderboard ──────────────────────────────────────────────────
  const timedTabs = tabs
    .filter(t => t.firstLoadMs && t.restoreLoadMs && t.restoreCount > 0)
    .map(t => {
      const savedPer = Math.max(0, t.firstLoadMs - t.restoreLoadMs);
      return { ...t, savedPer, totalSaved: savedPer * t.restoreCount };
    })
    .filter(t => t.totalSaved > 0) // restore slower than first load saves nothing; fmtTimeSaved(0) is null
    .sort((a, b) => b.totalSaved - a.totalSaved)
    .slice(0, 8);

  const loadCard = statsCard('Load time saved');
  if (timedTabs.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'stats-empty';
    empty.textContent = 'Timing data builds as you use the tool — restoring tabs here will start filling this in.';
    loadCard.appendChild(empty);
  } else {
    const maxTotal = timedTabs[0].totalSaved;
    for (const t of timedTabs) {
      const row = document.createElement('div');
      row.className = 'stats-load-row';
      const fav = document.createElement('div');
      fav.className = 'stats-load-fav';
      fav.style.cssText = `background:${t.cb};color:${t.cf}`;
      fav.textContent = t.letter || '?';
      const favSrc = localFaviconSrc(t);
      if (favSrc) {
        const img = document.createElement('img');
        img.src = favSrc;
        img.style.cssText = 'width:14px;height:14px;object-fit:contain;border-radius:3px';
        img.onerror = () => { img.remove(); };
        fav.innerHTML = '';
        fav.appendChild(img);
      }
      const body = document.createElement('div');
      body.className = 'stats-load-body';
      const title = document.createElement('div');
      title.className = 'stats-load-title';
      title.textContent = t.title || t.url;
      const meta = document.createElement('div');
      meta.className = 'stats-load-meta';
      meta.textContent = `${t.restoreCount} restore${t.restoreCount !== 1 ? 's' : ''} · ${fmtMs(t.firstLoadMs)} → ${fmtMs(t.restoreLoadMs)}`;
      const barTrack = document.createElement('div');
      barTrack.className = 'stats-load-bar-track';
      const barFill = document.createElement('div');
      barFill.className = 'stats-load-bar-fill';
      barFill.style.width = `${Math.round((t.totalSaved / maxTotal) * 100)}%`;
      barTrack.appendChild(barFill);
      body.appendChild(title);
      body.appendChild(meta);
      body.appendChild(barTrack);
      const saved = document.createElement('div');
      saved.className = 'stats-load-saved';
      saved.textContent = `~${fmtTimeSaved(t.totalSaved)}`;
      row.appendChild(fav);
      row.appendChild(body);
      row.appendChild(saved);
      loadCard.appendChild(row);
    }
  }
  view.appendChild(loadCard);

  // ── 4. Duplicate stats ────────────────────────────────────────────────────────
  const dupeCard = statsCard('Duplicates');

  // Current duplicate count
  const groups = {};
  for (const t of tabs) {
    if (!t.url) continue;
    (groups[t.url] = groups[t.url] || []).push(t);
  }
  let currentDupUrls = 0, currentExtraTabs = 0;
  for (const entries of Object.values(groups)) {
    if (entries.length <= 1) continue;
    const liveDupes  = entries.filter(e => e.liveTabId !== null);
    const savedDupes = entries.filter(e => e.liveTabId === null);
    const willDelete = (liveDupes.length > 1 ? liveDupes.length - 1 : 0) +
      (liveDupes.length > 0 ? savedDupes.length : Math.max(0, savedDupes.length - 1));
    if (willDelete > 0) { currentDupUrls++; currentExtraTabs += willDelete; }
  }

  const dupeTop = document.createElement('div');
  dupeTop.className = 'stats-dupe-top';

  const dupeStats = document.createElement('div');
  dupeStats.className = 'stats-dupe-nums';
  dupeStats.innerHTML = `
    <div class="stats-dupe-num">
      <div class="stats-dupe-big">${Number(stats.totalMerged) || 0}</div>
      <div class="stats-dupe-lbl">all-time merged</div>
    </div>
    <div class="stats-dupe-num">
      <div class="stats-dupe-big${currentExtraTabs > 0 ? ' danger' : ''}">${currentExtraTabs}</div>
      <div class="stats-dupe-lbl">duplicates now${currentExtraTabs > 0 ? ` across ${currentDupUrls} URL${currentDupUrls !== 1 ? 's' : ''}` : ''}</div>
    </div>`;
  dupeTop.appendChild(dupeStats);

  if (currentExtraTabs > 0) {
    const mergeBtn = document.createElement('button');
    mergeBtn.className = 'btn-sm';
    mergeBtn.textContent = '⧉  Merge now';
    mergeBtn.addEventListener('click', mergeDuplicates);
    dupeTop.appendChild(mergeBtn);
  }
  dupeCard.appendChild(dupeTop);

  // Sparkline of merge events (last 12 weeks)
  const mergeEvents = (stats.mergeEvents || []).filter(e => e.at > now - 12 * 7 * 86400000);
  if (mergeEvents.length > 0) {
    const sparkTitle = document.createElement('div');
    sparkTitle.className = 'stats-section-subtitle';
    sparkTitle.style.marginTop = '14px';
    sparkTitle.textContent = 'Merge activity — last 12 weeks';
    dupeCard.appendChild(sparkTitle);

    const sparkBuckets = Array.from({ length: 12 }, (_, i) => {
      const start = now - (11 - i) * 7 * 86400000;
      return { key: Math.floor(start / (7 * 86400000)), count: 0 };
    });
    const sparkMap = new Map(sparkBuckets.map(b => [b.key, b]));
    for (const ev of mergeEvents) {
      const key = Math.floor(ev.at / (7 * 86400000));
      const b = sparkMap.get(key);
      if (b) b.count += ev.count;
    }
    const maxSpark = Math.max(1, ...sparkBuckets.map(b => b.count));
    const spark = document.createElement('div');
    spark.className = 'stats-sparkline';
    for (const b of sparkBuckets) {
      const bar = document.createElement('div');
      bar.className = 'stats-spark-bar';
      bar.style.height = `${Math.max(2, Math.round((b.count / maxSpark) * 40))}px`;
      bar.title = `${b.count} merged`;
      spark.appendChild(bar);
    }
    dupeCard.appendChild(spark);
  } else if ((stats.totalMerged || 0) === 0) {
    const note = document.createElement('div');
    note.className = 'stats-empty';
    note.textContent = 'No duplicates merged yet. Use ⧉ Merge duplicates in the status bar to clean them up.';
    dupeCard.appendChild(note);
  }

  view.appendChild(dupeCard);
}

// ─── Layouts view ─────────────────────────────────────────────────────────────

function renderLayoutsView() {
  const list = document.getElementById('layouts-list');
  list.innerHTML = '';
  const layouts = state.windowLayouts || {};
  if (Object.keys(layouts).length === 0) return;

  for (const [pid, layout] of Object.entries(layouts)) {
    const proj = state.projects[pid];
    if (!proj) continue;
    const card = document.createElement('div');
    card.className = 'layout-project-card';
    const header = document.createElement('div');
    header.className = 'layout-card-header';
    const dot = document.createElement('span');
    dot.className = 'nav-dot'; dot.style.background = proj.color;
    header.appendChild(dot);
    header.appendChild(document.createTextNode(proj.name));
    const restoreBtn = document.createElement('button');
    restoreBtn.className = 'btn-sm';
    restoreBtn.style.marginLeft = 'auto';
    restoreBtn.textContent = 'Restore';
    restoreBtn.addEventListener('click', () =>
      chrome.runtime.sendMessage({ type: 'restoreProject', projectId: pid })
    );
    header.appendChild(restoreBtn);
    card.appendChild(header);

    (layout.windows || []).forEach((win, wi) => {
      const winDiv = document.createElement('div');
      winDiv.className = 'layout-win';
      const lbl = document.createElement('div');
      lbl.className = 'layout-win-label';
      const bounds = win.bounds;
      lbl.textContent = `Window ${wi + 1}${bounds ? ` · ${bounds.width}×${bounds.height}` : ''}`;
      winDiv.appendChild(lbl);
      (win.tabIds || []).slice(0, 8).forEach(tid => {
        const entry = state.tabs[tid];
        if (!entry) return;
        const t = document.createElement('div');
        t.className = 'layout-tab-entry';
        t.textContent = `• ${entry.title || entry.url || tid}`;
        winDiv.appendChild(t);
      });
      if ((win.tabIds || []).length > 8) {
        const more = document.createElement('div');
        more.className = 'layout-tab-entry';
        more.style.color = 'var(--text-muted)';
        more.textContent = `  + ${win.tabIds.length - 8} more…`;
        winDiv.appendChild(more);
      }
      card.appendChild(winDiv);
    });
    list.appendChild(card);
  }
}

// ─── Settings view ────────────────────────────────────────────────────────────

// ─── Changelog ───────────────────────────────────────────────────────────────
// Content lives in changelog-data.js (loaded before this file), so it can be
// updated without touching this file.

const CHANGELOG = globalThis.TABOSAURUS_CHANGELOG;

const SETTINGS_SPEC = [
  { group: 'Tabs & routing', items: [
    { key: 'routingMode',          label: 'New-tab routing',             desc: 'Where freshly opened tabs land before you file them.',
      kind: 'seg', opts: [{ value:'inbox', label:'Inbox-first' }, { value:'project', label:'Active project' }] },
    { key: 'focusExistingTab',     label: 'Focus existing tab',          desc: 'Jump to an already-open tab instead of duplicating it.',                     kind: 'toggle' },
    { key: 'openSideBySide',       label: '"Open side by side" helper',  desc: 'Snap selected tabs into tiled windows for comparison.',                      kind: 'toggle' },
    { key: 'confirmBulkClose',     label: 'Confirm before bulk close',   desc: 'Ask before closing multiple tabs in one action.',                            kind: 'toggle' },
    { key: 'keepThreshold',        label: 'Keep after N opens',          desc: "Closing a tab saves it once you've opened it this many times. Pinned or filed tabs are always kept.",
      kind: 'stepper', min: 1, max: 20, fallback: 3 },
    { key: 'spotlightResultLimit', label: 'Spotlight default results',    desc: 'How many tabs to show in spotlight when there is no search query.',
      kind: 'stepper', min: 1, max: 50, fallback: 10 },
    { key: 'flagNotificationTabs', label: 'Flag tabs needing attention',  desc: 'Pin tabs with an unread badge in their title or playing audio to the top of spotlight.', kind: 'toggle' },
    { key: 'inheritOpenerProject', label: 'Links follow their project',   desc: 'A tab opened from another tab joins that tab\'s project instead of the active one.', kind: 'toggle' },
    { key: 'spotlightProjectBoost', label: 'Prioritize current project',  desc: 'Spotlight ranks tabs from the project you are in above other matches.', kind: 'toggle' },
    { key: 'numberedTabShortcuts', label: 'Numbered tab shortcuts',       desc: 'Show 1-5 badges on spotlight results. Press a number to jump straight to that result (press Tab first if you\'ve typed a search).', kind: 'toggle' },
  ]},
  { group: 'Appearance', items: [
    { key: 'pageIndicator',        label: 'On-page project indicator',    desc: 'Show a small pill in the corner of every page marking the active project. Reload open tabs to apply.', kind: 'toggle' },
    { key: 'starPrompt',           label: 'Ask for a GitHub star',        desc: 'Once Tabosaurus has helped for a week, show a one-time note asking for a star. Nothing is sent anywhere.', kind: 'toggle' },
  ]},
  { group: 'Privacy and sharing', items: [
    { key: 'sensitiveWindow',  label: 'Sensitive window',  desc: 'Keep sensitive tabs (sensitive projects and matching sites) in their own window, so sharing your work window never shows them.', kind: 'toggle' },
    { key: 'sensitiveMarkers', label: 'Red favicon on sensitive tabs', desc: 'Replace the site icon with a red square so you can spot sensitive tabs before clicking.', kind: 'toggle' },
  ]},
];

async function renderSettingsView() {
  const view = document.getElementById('settings-view');

  const layout = document.createElement('div');
  layout.className = 'settings-layout';

  // ── Left column: settings + backup ──────────────────────────────────────────
  const main = document.createElement('div');
  main.className = 'settings-main';

  const card = document.createElement('div');
  card.className = 'settings-card';
  for (const group of SETTINGS_SPEC) {
    const grpEl = document.createElement('div');
    grpEl.className = 'settings-group';
    const title = document.createElement('div');
    title.className = 'settings-group-title';
    title.textContent = group.group;
    grpEl.appendChild(title);
    for (const item of group.items) grpEl.appendChild(buildSettingRow(item));
    card.appendChild(grpEl);
  }

  const footer = document.createElement('div');
  footer.className = 'settings-group';
  footer.style.color = 'var(--text-muted)';
  footer.style.fontSize = '11px';
  footer.style.fontFamily = 'var(--mono)';
  footer.textContent = 'All settings stored in chrome.storage.local · never leaves this machine';
  card.appendChild(footer);
  card.appendChild(starNote(STAR_SHORT));
  main.appendChild(card);

  const shortcutsTitle = document.createElement('div');
  shortcutsTitle.className = 'settings-side-title';
  shortcutsTitle.style.paddingTop = '12px';
  shortcutsTitle.textContent = 'Keyboard shortcuts';
  main.appendChild(shortcutsTitle);
  main.appendChild(await buildShortcutsCard());

  const dataTitle = document.createElement('div');
  dataTitle.className = 'settings-side-title';
  dataTitle.style.paddingTop = '12px';
  dataTitle.textContent = 'Backup & Restore';
  main.appendChild(dataTitle);
  main.appendChild(buildDataCard());

  // ── Right column: URL rules (the changelog opens from the version badge) ─────
  const side = document.createElement('div');
  side.className = 'settings-side';
  const clTitle = document.createElement('div');
  clTitle.className = 'settings-side-title';
  clTitle.textContent = 'URL rules';
  side.appendChild(clTitle);
  side.appendChild(buildRulesPanel());

  layout.appendChild(main);
  layout.appendChild(side);
  view.replaceChildren(layout);   // atomic: overlapping async renders must not stack
}

// ─── URL rules editor (Close on merge / Sensitive sites) ──────────────────────
// Rules are {type, value, enabled}. The draft keeps blank/invalid rows the
// background would drop, and survives the re-render each save triggers.

const RULE_TABS = [
  { key: 'mergeCloseUrls', label: 'Close on merge', unit: 'to close',
    desc: '"Merge duplicates" also closes every tab matching an enabled rule.' },
  { key: 'sensitiveUrls',  label: 'Sensitive sites', unit: 'matching',
    desc: 'Tabs matching an enabled rule are treated as sensitive. "Mark this site sensitive" in Spotlight adds a Domain rule.' },
  { key: 'spotlightHideUrls', label: 'Hide from Spotlight', unit: 'hidden',
    desc: 'Tabs matching an enabled rule never appear in Spotlight search or lists. They stay in your projects.' },
];
const RULE_TYPES = [
  { value: 'domain',     label: 'Domain',      ph: 'example.com (includes subdomains)' },
  { value: 'startswith', label: 'Starts with', ph: 'https://example.com/admin' },
  { value: 'contains',   label: 'Contains',    ph: '/oauth/callback' },
  { value: 'regex',      label: 'Regex',       ph: '^https://.*\\.corp\\.net/' },
];
let ruleTab = 'mergeCloseUrls';
const ruleDrafts = {};            // key -> [{id, type, value, enabled}]
const ruleOpen = new Set();       // ids of rows showing their matching tabs
let ruleSeq = 0;

function regexError(v) { try { new RegExp(v); return ''; } catch (e) { return e.message.replace(/^Invalid regular expression: /, ''); } }
const ruleIsValid = r => r.value.trim() && !(r.type === 'regex' && regexError(r.value));
const stripRule = r => ({ type: r.type, value: r.value.trim(), enabled: r.enabled });

// Draft survives our own saves; an outside change (e.g. Spotlight) reseeds it.
function ruleDraft(key) {
  const saved = state.settings?.[key] || [];
  const draft = ruleDrafts[key];
  const same = draft && JSON.stringify(draft.filter(ruleIsValid).map(stripRule)) === JSON.stringify(saved.map(stripRule));
  if (!same) ruleDrafts[key] = saved.map(r => ({ id: ++ruleSeq, ...r }));
  return ruleDrafts[key];
}
const saveRules = key => chrome.runtime.sendMessage({ type: 'updateSettings', settings: { [key]: ruleDrafts[key].filter(ruleIsValid).map(stripRule) } });

function buildRulesPanel() {
  const card = document.createElement('div');
  card.className = 'settings-card rules-panel';
  const spec = RULE_TABS.find(t => t.key === ruleTab);
  const draft = ruleDraft(spec.key);

  const tabs = document.createElement('div');
  tabs.className = 'rules-tabs';
  for (const t of RULE_TABS) {
    const b = document.createElement('button');
    b.className = `rules-tab${t.key === ruleTab ? ' active' : ''}`;
    b.textContent = t.label;
    b.setAttribute('aria-pressed', String(t.key === ruleTab));
    b.addEventListener('click', () => { ruleTab = t.key; renderSettingsView(); });
    tabs.appendChild(b);
  }
  card.appendChild(tabs);

  const desc = document.createElement('div');
  desc.className = 'settings-desc rules-desc';
  desc.textContent = spec.desc;
  card.appendChild(desc);

  const list = document.createElement('div');
  const badges = new Map();   // rule id -> {badge, preview}
  for (const r of draft) list.appendChild(buildRuleRow(spec.key, draft, r, badges, list));
  card.appendChild(list);

  const add = document.createElement('button');
  add.className = 'rules-add';
  add.textContent = '+ Add rule';
  add.addEventListener('click', () => { draft.push({ id: ++ruleSeq, type: 'domain', value: '', enabled: true }); renderSettingsView(); });
  card.appendChild(add);

  const summary = document.createElement('div');
  summary.className = 'rules-summary';
  card.appendChild(summary);

  // Live preview from the background (counts + a few titles per rule).
  chrome.runtime.sendMessage({ type: 'countRuleMatches', key: spec.key, rules: draft.map(stripRule) }).then(res => {
    if (!res?.ok || !card.isConnected) return;
    draft.forEach((r, i) => {
      const { badge, preview } = badges.get(r.id);
      const { count, titles } = res.rules[i];
      badge.textContent = `${count} open tab${count === 1 ? '' : 's'}`;
      badge.classList.toggle('hit', count > 0 && r.enabled);
      preview.replaceChildren(...(titles.length ? titles : ['No matching tabs']).map(t => { const d = document.createElement('div'); d.textContent = t; return d; }));
      if (count > titles.length) { const d = document.createElement('div'); d.textContent = `+${count - titles.length} more`; preview.appendChild(d); }
    });
    summary.textContent = spec.key === 'mergeCloseUrls'
      ? `Merge duplicates would close ${res.total} tab${res.total === 1 ? '' : 's'} matched by these rules now`
      : spec.key === 'spotlightHideUrls'
      ? `${res.total} tab${res.total === 1 ? '' : 's'} currently hidden from Spotlight by these rules`
      : `${res.total} tab${res.total === 1 ? '' : 's'} currently treated as sensitive by these rules`;
  });
  return card;
}

function buildRuleRow(key, draft, r, badges, list) {
  const row = document.createElement('div');
  row.className = 'rule-row';
  const line = document.createElement('div');
  line.className = 'rule-line';

  const sel = document.createElement('select');
  sel.className = 'rule-type';
  sel.setAttribute('aria-label', 'Match type');
  for (const t of RULE_TYPES) { const o = document.createElement('option'); o.value = t.value; o.textContent = t.label; sel.appendChild(o); }
  sel.value = r.type;

  const input = document.createElement('input');
  input.className = 'rule-value';
  input.value = r.value;
  input.spellcheck = false;
  input.setAttribute('aria-label', 'Pattern');
  const syncInput = () => { input.placeholder = RULE_TYPES.find(t => t.value === r.type).ph; };
  syncInput();

  const toggle = document.createElement('div');
  toggle.className = `toggle-wrap ${r.enabled ? 'on' : 'off'}`;
  toggle.setAttribute('role', 'switch');
  toggle.setAttribute('aria-checked', String(r.enabled));
  toggle.setAttribute('aria-label', 'Rule enabled');
  toggle.tabIndex = 0;
  const knob = document.createElement('div');
  knob.className = 'toggle-knob';
  toggle.appendChild(knob);

  const del = document.createElement('button');
  del.className = 'rule-del';
  del.textContent = '✕';
  del.setAttribute('aria-label', 'Delete rule');

  line.append(sel, input, toggle, del);

  const meta = document.createElement('div');
  meta.className = 'rule-meta';
  const badge = document.createElement('button');
  badge.className = 'rule-badge';
  badge.textContent = '…';
  const err = document.createElement('span');
  err.className = 'rule-err';
  meta.append(badge, err);

  const preview = document.createElement('div');
  preview.className = 'rule-preview';
  preview.hidden = !ruleOpen.has(r.id);
  badge.addEventListener('click', () => { preview.hidden = !preview.hidden; preview.hidden ? ruleOpen.delete(r.id) : ruleOpen.add(r.id); });
  badges.set(r.id, { badge, preview });

  const showErr = () => { err.textContent = r.type === 'regex' && r.value.trim() ? regexError(r.value) : ''; };
  showErr();

  // Commit on change (blur/Enter), not per keystroke: each save re-renders this view.
  sel.addEventListener('change', () => { r.type = sel.value; syncInput(); showErr(); saveRules(key).then(renderSettingsView); });
  input.addEventListener('input', () => { r.value = input.value; showErr(); });
  input.addEventListener('change', () => { r.value = input.value; saveRules(key).then(renderSettingsView); });
  const flip = () => { r.enabled = !r.enabled; saveRules(key).then(renderSettingsView); };
  toggle.addEventListener('click', flip);
  toggle.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); flip(); } });
  del.addEventListener('click', () => { draft.splice(draft.indexOf(r), 1); saveRules(key).then(renderSettingsView); });

  row.append(line, meta, preview);
  return row;
}

// Modal shell shared by the changelog and the star prompt. Returns dismiss().
function openModal(title, body, onClose) {
  const backdrop = document.createElement('div');
  backdrop.className = 'cl-modal-backdrop';

  const box = document.createElement('div');
  box.className = 'cl-modal';

  const header = document.createElement('div');
  header.className = 'cl-modal-header';
  const hTitle = document.createElement('span');
  hTitle.textContent = title;
  const close = document.createElement('button');
  close.className = 'cl-modal-close';
  close.textContent = '✕';
  close.setAttribute('aria-label', 'Close');
  header.appendChild(hTitle);
  header.appendChild(close);
  box.appendChild(header);
  box.appendChild(body);
  backdrop.appendChild(box);

  const dismiss = () => { backdrop.remove(); document.removeEventListener('keydown', onKey); onClose?.(); };
  const onKey = (ev) => { if (ev.key === 'Escape') dismiss(); };
  close.addEventListener('click', dismiss);
  backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) dismiss(); });
  document.addEventListener('keydown', onKey);

  document.body.appendChild(backdrop);
  return dismiss;
}

// "<text> Star on GitHub" footer line.
function starNote(text) {
  const note = document.createElement('div');
  note.className = 'star-note';
  const link = document.createElement('a');
  link.href = REPO_URL; link.target = '_blank'; link.rel = 'noopener';
  link.textContent = 'Star on GitHub';
  note.append(text + ' ', link);
  return note;
}

// Full changelog in a modal, scrolled to (and highlighting) the clicked version.
function openChangelogModal(focusVersion) {
  const body = document.createElement('div');
  body.className = 'cl-modal-body';
  let focusEl = null;
  for (const entry of CHANGELOG) {
    const el = document.createElement('div');
    el.className = 'changelog-entry';
    if (entry.version === focusVersion) el.classList.add('focused');
    const vrow = document.createElement('div');
    vrow.className = 'changelog-version-row';
    vrow.innerHTML = `
      <span class="changelog-version">v${entry.version}</span>
      ${entry.tag ? `<span class="changelog-tag">${entry.tag}</span>` : ''}
      <span class="changelog-date">${entry.date}</span>`;
    const ul = document.createElement('ul');
    ul.className = 'changelog-items';
    for (const item of entry.items) {
      const li = document.createElement('li');
      li.textContent = item;
      ul.appendChild(li);
    }
    el.appendChild(vrow);
    el.appendChild(ul);
    body.appendChild(el);
    if (entry.version === focusVersion) focusEl = el;
  }
  body.appendChild(starNote('Enjoying the updates? ' + STAR_LINE));
  openModal('Changelog', body);
  if (focusEl) focusEl.scrollIntoView({ block: 'nearest' });
}

// One-time ask, shown only when background says Tabosaurus has earned it.
// Closing without choosing counts as "Maybe later".
async function maybeShowStarPrompt() {
  let r;
  try { r = await chrome.runtime.sendMessage({ type: 'getStarPrompt' }); } catch { return; }
  if (!r?.show) return;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const wins = [];
  if (r.merged)   wins.push(`merged ${plural(r.merged, 'duplicate tab')}`);
  if (r.projects) wins.push(`kept ${plural(r.projects, 'project')} organized`);

  let answer = 'later';
  const body = document.createElement('div');
  const stats = document.createElement('div');
  stats.className = 'star-note';
  stats.textContent = `🦖 Tabosaurus has ${wins.join(' and ')} for you.`;
  const line = document.createElement('div');
  line.className = 'star-note';
  line.textContent = STAR_LINE;
  const actions = document.createElement('div');
  actions.className = 'star-actions';
  const btn = (label, a, el = document.createElement('button')) => {
    el.className = 'btn-sm'; el.textContent = label;
    el.addEventListener('click', () => { answer = a; dismiss(); });
    return el;
  };
  const star = document.createElement('a');
  star.href = REPO_URL; star.target = '_blank'; star.rel = 'noopener';
  actions.append(btn("Don't ask again", 'never'), btn('Maybe later', 'later'), btn('⭐ Star on GitHub', 'star', star));
  body.append(stats, line, actions);
  const dismiss = openModal('Enjoying Tabosaurus?', body,
    () => chrome.runtime.sendMessage({ type: 'answerStarPrompt', answer }));
}

function buildSettingRow(item) {
  const row = document.createElement('div');
  row.className = 'settings-row';
  const text = document.createElement('div');
  text.className = 'settings-text';
  const lbl = document.createElement('div');
  lbl.className = 'settings-label'; lbl.textContent = item.label;
  const desc = document.createElement('div');
  desc.className = 'settings-desc'; desc.textContent = item.desc;
  text.appendChild(lbl); text.appendChild(desc);
  row.appendChild(text);

  const val = state.settings?.[item.key];

  if (item.kind === 'toggle') {
    const toggle = document.createElement('div');
    const on = !!val;
    toggle.className = `toggle-wrap ${on ? 'on' : 'off'}`;
    const knob = document.createElement('div');
    knob.className = 'toggle-knob';
    toggle.appendChild(knob);
    toggle.addEventListener('click', async () => {
      await chrome.runtime.sendMessage({ type: 'updateSettings', settings: { [item.key]: !on } });
    });
    row.appendChild(toggle);
  } else if (item.kind === 'seg') {
    const seg = document.createElement('div');
    seg.className = 'seg-ctrl';
    for (const opt of item.opts) {
      const btn = document.createElement('div');
      const isActive = val === opt.value;
      btn.className = `seg-opt ${isActive ? 'active' : 'inactive'}`;
      btn.textContent = opt.label;
      btn.addEventListener('click', async () => {
        await chrome.runtime.sendMessage({ type: 'updateSettings', settings: { [item.key]: opt.value } });
      });
      seg.appendChild(btn);
    }
    row.appendChild(seg);
  } else if (item.kind === 'stepper') {
    const min = item.min ?? 1;
    const max = item.max ?? 99;
    let cur = Number.isFinite(val) ? val : (item.fallback ?? min);
    cur = Math.min(max, Math.max(min, Math.round(cur)));

    const stepper = document.createElement('div');
    stepper.className = 'stepper-ctrl';
    const dec = document.createElement('button');
    dec.className = 'stepper-btn'; dec.textContent = '−';
    const num = document.createElement('span');
    num.className = 'stepper-val'; num.textContent = cur;
    const inc = document.createElement('button');
    inc.className = 'stepper-btn'; inc.textContent = '+';

    const apply = async (next) => {
      const clamped = Math.min(max, Math.max(min, next));
      if (clamped === cur) return;
      cur = clamped;
      num.textContent = cur;
      dec.disabled = cur <= min;
      inc.disabled = cur >= max;
      await chrome.runtime.sendMessage({ type: 'updateSettings', settings: { [item.key]: cur } });
    };
    dec.addEventListener('click', () => apply(cur - 1));
    inc.addEventListener('click', () => apply(cur + 1));
    dec.disabled = cur <= min;
    inc.disabled = cur >= max;

    stepper.appendChild(dec); stepper.appendChild(num); stepper.appendChild(inc);
    row.appendChild(stepper);
  }
  return row;
}

// ─── Keyboard shortcuts ─────────────────────────────────────────────────────
// Chrome owns the actual key bindings (chrome://extensions/shortcuts) — an
// extension can't set them programmatically, only read and link out to them.

async function buildShortcutsCard() {
  const card = document.createElement('div');
  card.className = 'settings-card';

  const grp = document.createElement('div');
  grp.className = 'settings-group';

  const commands = await chrome.commands.getAll();
  for (const cmd of commands) {
    const row = document.createElement('div');
    row.className = 'settings-row shortcut-row';
    const text = document.createElement('div');
    text.className = 'settings-text';
    // _execute_action is Chrome's built-in "click the toolbar icon" command; it has no manifest description.
    const label = cmd.name === '_execute_action' ? 'Open Tabosaurus (toolbar icon)' : (cmd.description || cmd.name);
    text.innerHTML = `<div class="settings-label">${label}</div>`;
    const key = document.createElement('div');
    key.className = 'shortcut-key' + (cmd.shortcut ? '' : ' unset');
    key.textContent = cmd.shortcut || 'Not set';
    if (!cmd.shortcut) key.title = 'Unset — likely conflicts with another extension';
    row.appendChild(text);
    row.appendChild(key);
    grp.appendChild(row);
  }
  card.appendChild(grp);

  const changeGrp = document.createElement('div');
  changeGrp.className = 'settings-group';
  const changeRow = document.createElement('div');
  changeRow.className = 'settings-row';
  const changeText = document.createElement('div');
  changeText.className = 'settings-text';
  changeText.innerHTML = `<div class="settings-desc">Shortcuts are rebound in Chrome's own settings — reassign any that are unset or conflicting.</div>`;
  const changeBtn = document.createElement('button');
  changeBtn.className = 'bulk-btn';
  changeBtn.textContent = 'Change shortcuts…';
  changeBtn.addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));
  changeRow.appendChild(changeText);
  changeRow.appendChild(changeBtn);
  changeGrp.appendChild(changeRow);
  card.appendChild(changeGrp);

  return card;
}

// ─── Backup & Restore (JSON export / import) ───────────────────────────────────

function buildDataCard() {
  const card = document.createElement('div');
  card.className = 'settings-card';

  const grp = document.createElement('div');
  grp.className = 'settings-group';

  // Export row
  const exportRow = document.createElement('div');
  exportRow.className = 'settings-row';
  const exText = document.createElement('div');
  exText.className = 'settings-text';
  exText.innerHTML = `<div class="settings-label">Export data</div>
    <div class="settings-desc">Download all projects, tabs, layouts and settings as a JSON file.</div>`;
  const exBtn = document.createElement('button');
  exBtn.className = 'bulk-btn';
  exBtn.textContent = '↓ Export JSON';
  exBtn.addEventListener('click', exportData);
  exportRow.appendChild(exText);
  exportRow.appendChild(exBtn);
  grp.appendChild(exportRow);

  // Import row
  const importRow = document.createElement('div');
  importRow.className = 'settings-row';
  const imText = document.createElement('div');
  imText.className = 'settings-text';
  imText.innerHTML = `<div class="settings-label">Import data</div>
    <div class="settings-desc">Load a JSON backup. You'll choose whether to replace everything or merge it in.</div>`;
  const imBtn = document.createElement('button');
  imBtn.className = 'bulk-btn';
  imBtn.textContent = '↑ Import JSON';
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'application/json,.json';
  fileInput.style.display = 'none';
  fileInput.addEventListener('change', onImportFileChosen);
  imBtn.addEventListener('click', () => fileInput.click());
  importRow.appendChild(imText);
  importRow.appendChild(imBtn);
  importRow.appendChild(fileInput);
  grp.appendChild(importRow);

  card.appendChild(grp);

  const note = document.createElement('div');
  note.className = 'settings-group';
  note.style.cssText = 'color:var(--text-muted);font-size:11px;font-family:var(--mono);';
  note.textContent = 'Backups stay on your machine. Keep one before big cleanups or browser changes.';
  card.appendChild(note);

  return card;
}

async function exportData() {
  const resp = await chrome.runtime.sendMessage({ type: 'exportData' });
  if (!resp?.ok) { alert('Export failed.'); return; }
  const json = JSON.stringify(resp.payload, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tabosaurus-backup-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function onImportFileChosen(e) {
  const file = e.target.files?.[0];
  e.target.value = ''; // allow re-selecting the same file later
  if (!file) return;

  let payload;
  try {
    payload = JSON.parse(await file.text());
  } catch {
    alert('That file isn’t valid JSON.');
    return;
  }

  const mode = await askImportMode(payload);
  if (!mode) return; // cancelled

  const resp = await chrome.runtime.sendMessage({ type: 'importData', mode, payload });
  if (!resp?.ok) {
    alert(resp?.error || 'Import failed.');
    return;
  }
  // State updates flow back via chrome.storage.onChanged → render().
}

// Modal asking the user to Replace or Merge. Resolves to 'replace' | 'merge' | null.
function askImportMode(payload) {
  return new Promise((resolve) => {
    const projects = Object.keys(payload?.state?.projects || payload?.projects || {}).length;
    const tabs     = Object.keys(payload?.state?.tabs || payload?.tabs || {}).length;

    const backdrop = document.createElement('div');
    backdrop.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;z-index:9999;';

    const box = document.createElement('div');
    box.style.cssText = 'background:var(--card);border:1px solid var(--border);border-radius:14px;padding:22px;max-width:380px;width:90%;box-shadow:0 18px 50px rgba(0,0,0,0.45);font-family:var(--font);color:var(--text);';
    box.innerHTML = `
      <div style="font:600 15px var(--font);margin-bottom:6px;">Import backup</div>
      <div style="color:var(--text-sub);font-size:13px;line-height:1.5;margin-bottom:18px;">
        This file has <b>${projects}</b> project(s) and <b>${tabs}</b> tab(s).
        <b>Replace</b> overwrites everything you have now. <b>Merge</b> adds it to your current data.
      </div>`;

    const btns = document.createElement('div');
    btns.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;';
    const finish = (val) => { backdrop.remove(); document.removeEventListener('keydown', onKey); resolve(val); };

    const cancel = document.createElement('button');
    cancel.className = 'bulk-btn';
    cancel.textContent = 'Cancel';
    cancel.addEventListener('click', () => finish(null));

    const merge = document.createElement('button');
    merge.className = 'bulk-btn';
    merge.textContent = 'Merge';
    merge.addEventListener('click', () => finish('merge'));

    const replace = document.createElement('button');
    replace.className = 'bulk-btn danger';
    replace.textContent = 'Replace all';
    replace.addEventListener('click', () => finish('replace'));

    btns.appendChild(cancel);
    btns.appendChild(merge);
    btns.appendChild(replace);
    box.appendChild(btns);
    backdrop.appendChild(box);
    backdrop.addEventListener('click', (ev) => { if (ev.target === backdrop) finish(null); });
    const onKey = (ev) => { if (ev.key === 'Escape') finish(null); };
    document.addEventListener('keydown', onKey);
    document.body.appendChild(backdrop);
  });
}

// ─── Status bar ───────────────────────────────────────────────────────────────

function renderStatusBar() {
  const liveCount  = Object.values(state.tabs).filter(t => t.liveTabId !== null).length;
  const totalCount = Object.keys(state.tabs).length;

  const urlCount = {};
  for (const t of Object.values(state.tabs)) {
    if (t.url) urlCount[t.url] = (urlCount[t.url] || 0) + 1;
  }
  const extraTabs = Object.values(urlCount).filter(c => c > 1).reduce((s, c) => s + c - 1, 0);

  const status = document.getElementById('status-text');
  let html = `<span style="color:var(--green)">●</span> Local · ${liveCount} live · ${totalCount} tracked`;
  if (extraTabs > 0) {
    html += ` · <span style="color:var(--amber,#e0a13a);cursor:pointer" id="dup-hint" title="Click to merge duplicates">⧉ ${extraTabs} duplicate${extraTabs > 1 ? 's' : ''}</span>`;
  }
  status.innerHTML = html;
  if (extraTabs > 0) {
    document.getElementById('dup-hint')?.addEventListener('click', mergeDuplicates);
  }
}

// ─── Actions ──────────────────────────────────────────────────────────────────

function setView(viewId) {
  activeView = viewId;
  filterQ    = '';
  selected.clear();
  const fi = document.getElementById('filter');
  if (fi) fi.value = '';
  render();
  if (viewId === 'stats') refreshStats();
}

async function refreshStats() {
  try {
    const resp = await chrome.runtime.sendMessage({ type: 'getState' });
    if (resp?.state) {
      state = resp.state;
      if (activeView === 'stats') renderStatsView(true);
    }
  } catch {}
}

async function focusTab(tabEntryId) {
  await chrome.runtime.sendMessage({ type: 'focusTab', tabEntryId });
}

async function mergeDuplicates() {
  const { dupUrls, extraTabs } = await chrome.runtime.sendMessage({ type: 'getDuplicateCount' });
  if (extraTabs === 0) { alert('No duplicate tabs found — everything looks clean.'); return; }
  const ok = window.confirm(
    `Merge ${extraTabs} duplicate tab entr${extraTabs === 1 ? 'y' : 'ies'} across ${dupUrls} URL${dupUrls === 1 ? '' : 's'}?\n\nThe most recently active copy of each URL is kept.`
  );
  if (!ok) return;
  const resp = await chrome.runtime.sendMessage({ type: 'mergeDuplicates' });
  if (resp.merged > 0) {
    const s = document.getElementById('status-text');
    s.innerHTML = `<span style="color:var(--green)">✓</span> Merged ${resp.merged} duplicate entr${resp.merged === 1 ? 'y' : 'ies'}`;
    setTimeout(renderStatusBar, 3000);
  }
}

async function closeSafely() {
  if (!window.confirm('Close all tabs safely?\n\nYour projects are saved. Reopen any project anytime — windows and all.')) return;
  await chrome.runtime.sendMessage({ type: 'closeSafely' });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function tabsOf(projId) {
  const hide = state.shareMode?.on === true;
  return Object.values(state.tabs)
    .filter(t => t.projectId === projId && !(hide && t.sensitive))
    .sort((a, b) => (b.lastActiveAt ?? b.addedAt) - (a.lastActiveAt ?? a.addedAt));
}

function shortUrl(url) {
  try {
    const u = new URL(url || '');
    const path = u.pathname.replace(/\/$/, '');
    return u.hostname + (path.length > 50 ? path.slice(0, 50) + '…' : path);
  } catch { return (url || '').slice(0, 70); }
}

function timeAgo(ts) {
  if (!ts) return '';
  const diff = Date.now() - ts;
  const s = Math.floor(diff / 1000);
  if (s < 60)  return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60)  return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24)  return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ─── Start ────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', init);
