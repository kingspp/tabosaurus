// fixtures.js — builders for seeding background.js state in tests.
// Mirrors the entry shape produced by createTabEntry() in background.js.

let seq = 0;

/** Build a single tab entry. Pass `liveTabId` to mark it as currently open. */
export function entry(over = {}) {
  const id = over.id || `e${seq++}`;
  const now = over.addedAt ?? 1_000_000;
  return {
    id,
    projectId:    'inbox',
    url:          'https://example.com/',
    title:        'Example',
    favIconUrl:   '',
    addedAt:      now,
    lastActiveAt: now,
    order:        0,
    pinned:       false,
    liveTabId:    null,
    liveWindowId: null,
    letter:       'E',
    cb:           'rgba(0,0,0,0.1)',
    cf:           '#fff',
    firstLoadMs:  null,
    restoreLoadMs: null,
    restoreCount: 0,
    lastRestoreAt: null,
    kept:         false,
    _countedUrl:  null,
    ...over,
  };
}

/**
 * Build a full tabosaurusState object. `tabs` may be an array of entries (keyed by id
 * automatically) or an already-keyed object. `projects` likewise accepts an
 * array of {id,name,...} (Inbox is added automatically if absent).
 */
export function state(over = {}) {
  const tabsArr = Array.isArray(over.tabs) ? over.tabs : Object.values(over.tabs || {});
  const tabs = {};
  for (const t of tabsArr) tabs[t.id] = t;

  const projects = { inbox: { id: 'inbox', name: 'Inbox', color: '#8b8d98', createdAt: 1, lastActiveAt: 1 } };
  const extraProjects = Array.isArray(over.projects) ? over.projects : Object.values(over.projects || {});
  for (const p of extraProjects) projects[p.id] = { color: '#4aa3e8', createdAt: 1, lastActiveAt: 1, ...p };

  return {
    projects,
    projectOrder: ['inbox', ...extraProjects.map(p => p.id).filter(id => id !== 'inbox')],
    tabs,
    windowLayouts: over.windowLayouts || {},
    viewedProjectId: over.viewedProjectId || 'inbox',
    settings: over.settings || undefined,            // let loadState apply DEFAULT_SETTINGS
    stats: over.stats || { totalMerged: 0, mergeEvents: [] },
    urlStats: over.urlStats || {},
    migratedHistorySplit: over.migratedHistorySplit ?? true,
    ...(over.sensitiveWindowId !== undefined ? { sensitiveWindowId: over.sensitiveWindowId } : {}),
    ...(over.shareMode ? { shareMode: { on: false, curtainTabId: null, prevActiveTabId: null, ...over.shareMode } } : {}),
  };
}

export function resetSeq() { seq = 0; }
