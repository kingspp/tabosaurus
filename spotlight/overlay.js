// spotlight/overlay.js — Tabosaurus Spotlight (injected content-script overlay)
(function () {
  'use strict';

  // ── Toggle ────────────────────────────────────────────────────────────────────
  const OVERLAY_ID = '__tabosaurus_spotlight__';
  // Framed: running inside spotlight/frame.html (host.js owns the iframe, dim and blur).
  const framed = window.top !== window;
  const existing = document.getElementById(OVERLAY_ID);
  if (existing) { existing.remove(); return; }

  // ── State ─────────────────────────────────────────────────────────────────────
  let tabosaurusState       = null;
  let currentProjectId      = null;
  let currentTabEntryId = null;
  let query           = '';
  let selIdx          = 0;
  let historyDebounce = null;
  let storageListener = null;
  let mouseHasMoved   = false;
  let subMode         = null;  // { onConfirm: fn } — inline input mode (e.g. new project)
  let listFocusMode   = false; // Tab was pressed — number shortcuts work even with a typed query

  // Safe sendMsg — closes the overlay gracefully if the
  // extension was reloaded and the content script context is now invalid.
  async function sendMsg(msg) {
    try {
      return await chrome.runtime.sendMessage(msg);
    } catch (e) {
      if (e?.message?.includes('Extension context invalidated')) {
        close();
        return {}; // stale page after an extension reload: overlay is closed, nothing to report
      }
      throw e;
    }
  }

  const COMMANDS = [
    { glyph: '⇄',  label: 'Switch project',           kbd: '⌥⇧.', action: 'switchProject'   },
    { glyph: '❏',  label: 'Open side by side',        kbd: '',     action: 'sideBySide'      },
    { glyph: '+',  label: 'New project',               kbd: '',     action: 'newProject'      },
    { glyph: '▦',  label: 'Open dashboard',            kbd: '⌥⇧D', action: 'openDashboard'   },
    { glyph: '◔',  label: '/stat — Open statistics',   kbd: '',     action: 'openStats'       },
    { glyph: '⧉',  label: 'Merge duplicate tabs',     kbd: '',     action: 'mergeDuplicates' },
    { glyph: '⇅',  label: 'Order tabs',               kbd: '',     action: 'orderTabs'       },
    { glyph: '⏻',  label: 'Close everything safely',  kbd: '',     action: 'closeSafely'     },
    { glyph: '⚿',  label: 'Mark this site sensitive', kbd: '',     action: 'toggleSensitiveSite' },
    { glyph: '◉',  label: 'Start Share mode',         kbd: '',     action: 'toggleShareMode'     },
  ];
  // Share-mode label depends on live state, so resolve it at render time.
  const shareLabel = c => c.action === 'toggleShareMode' && tabosaurusState?.shareMode?.on
    ? { ...c, label: 'Stop Share mode' } : c;

  // ── Shadow host ───────────────────────────────────────────────────────────────
  const host = document.createElement('div');
  host.id = OVERLAY_ID;
  Object.assign(host.style, {
    position:             'fixed',
    inset:                '0',
    zIndex:               '2147483647',
    display:              'flex',
    alignItems:           'flex-start',
    justifyContent:       'center',
    paddingTop:           '14vh',
    background:           framed ? 'transparent' : 'rgba(0,0,0,0.45)',
    backdropFilter:       framed ? 'none' : 'blur(6px)',
    WebkitBackdropFilter: framed ? 'none' : 'blur(6px)',
  });

  const root = host.attachShadow({ mode: 'closed' });

  // ── CSS ───────────────────────────────────────────────────────────────────────
  const styleEl = document.createElement('style');
  styleEl.textContent = `
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

    :host {
      --bg:          rgba(20,21,26,0.97);
      --border:      rgba(255,255,255,0.12);
      --border-row:  rgba(255,255,255,0.07);
      --text:        #f0f0f2;
      --text-sub:    #c9cace;
      --text-muted:  #66676e;
      --accent:      #48d49a;
      --accent-bg:   rgba(72,212,154,0.13);
      --accent-side: #48d49a;
      --icon-bg:     rgba(255,255,255,0.06);
      --kbd-bg:      rgba(255,255,255,0.07);
      --kbd-bdr:     rgba(255,255,255,0.1);
      --font:        'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
      --mono:        'Geist Mono', ui-monospace, 'SF Mono', Menlo, monospace;
    }
    /* Explicit light theme — applies regardless of OS setting */
    :host([data-theme="light"]) {
      --bg:          rgba(250,250,252,0.98);
      --border:      rgba(0,0,0,0.12);
      --border-row:  rgba(0,0,0,0.06);
      --text:        #15161a;
      --text-sub:    #3a3b40;
      --text-muted:  #9a9ba0;
      --accent:      #1f8a5b;
      --accent-bg:   rgba(31,138,91,0.1);
      --accent-side: #1f8a5b;
      --icon-bg:     rgba(0,0,0,0.05);
      --kbd-bg:      rgba(0,0,0,0.05);
      --kbd-bdr:     rgba(0,0,0,0.08);
    }
    /* System theme — follow OS preference */
    @media (prefers-color-scheme: light) {
      :host([data-theme="system"]), :host(:not([data-theme])) {
        --bg:          rgba(250,250,252,0.98);
        --border:      rgba(0,0,0,0.12);
        --border-row:  rgba(0,0,0,0.06);
        --text:        #15161a;
        --text-sub:    #3a3b40;
        --text-muted:  #9a9ba0;
        --accent:      #1f8a5b;
        --accent-bg:   rgba(31,138,91,0.1);
        --accent-side: #1f8a5b;
        --icon-bg:     rgba(0,0,0,0.05);
        --kbd-bg:      rgba(0,0,0,0.05);
        --kbd-bdr:     rgba(0,0,0,0.08);
      }
    }

    #spotlight {
      display: flex; flex-direction: column;
      width: 640px; max-height: 560px;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 15px; overflow: hidden;
      box-shadow: 0 40px 90px -20px rgba(0,0,0,0.9);
      font-family: var(--font); -webkit-font-smoothing: antialiased;
    }

    /* search row */
    .search-row {
      display: flex; align-items: center; gap: 13px;
      padding: 17px 19px; border-bottom: 1px solid var(--border-row); flex: none;
    }
    .search-glyph { font-size: 19px; color: var(--accent); flex: none; }
    #query {
      flex: 1; background: transparent; border: none; outline: none;
      color: var(--text); font: 400 16px var(--font);
    }
    #query::placeholder { color: var(--text-muted); }
    .esc-hint {
      display: inline-flex; align-items: center; justify-content: center;
      height: 20px; padding: 0 7px; border-radius: 5px;
      background: var(--kbd-bg); border: 1px solid var(--kbd-bdr);
      color: var(--text-muted); font: 500 11px var(--mono); flex: none;
    }

    /* results */
    #results-wrap { flex: 1; overflow-y: auto; padding: 8px; }
    #results-wrap::-webkit-scrollbar { width: 5px; }
    #results-wrap::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.12); border-radius: 5px; }

    .section-label {
      font: 500 10px var(--mono); letter-spacing: 0.14em; text-transform: uppercase;
      color: var(--text-muted); padding: 7px 10px 6px;
    }

    /* close/action buttons on tab rows */
    .tab-close, .tab-action-btn {
      display: none; align-items: center; justify-content: center;
      width: 20px; height: 20px; border-radius: 5px; border: none;
      background: transparent; color: var(--text-muted);
      font-size: 12px; cursor: pointer; flex: none; padding: 0;
      transition: background 0.08s, color 0.08s; font-weight: 500;
    }
    .tab-close { font-size: 14px; }
    .tab-close:hover { background: rgba(236,125,144,0.18); color: #ec7d90; }
    .tab-action-btn:hover { background: rgba(72,212,154,0.18); color: #48d49a; }
    .nav-row:hover .tab-close,
    .nav-row.selected .tab-close,
    .nav-row:hover .tab-action-btn,
    .nav-row.selected .tab-action-btn { display: flex; }

    /* shared nav-row base */
    .nav-row {
      position: relative;
      display: flex; align-items: center; gap: 12px;
      padding: 9px 11px; border-radius: 10px; cursor: pointer;
      transition: background 0.08s;
    }
    .nav-num {
      position: absolute; top: 2px; left: 2px;
      width: 15px; height: 15px; border-radius: 4px;
      display: flex; align-items: center; justify-content: center;
      background: var(--kbd-bg); border: 1px solid var(--kbd-bdr);
      color: var(--text-muted); font: 600 10px var(--mono);
      pointer-events: none; z-index: 1;
    }
    /* Highlight is driven only by .selected (mouse and keyboard both route
       through selIdx + highlightSel()) so there's a single source of truth
       and never two rows lit at once. */
    .nav-row.selected {
      background: var(--accent-bg);
      box-shadow: inset 2px 0 0 var(--accent-side);
    }

    /* tab rows */
    .tab-fav {
      width: 26px; height: 26px; border-radius: 7px;
      display: flex; align-items: center; justify-content: center;
      font: 600 11px var(--mono); flex: none;
    }
    .tab-body { flex: 1; min-width: 0; }
    .tab-title-text {
      font-size: 14px; color: var(--text);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .tab-url-text {
      font: 400 11px var(--mono); color: var(--text-muted);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px;
    }
    .tab-meta { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex: none; }
    .proj-tag { display: inline-flex; align-items: center; gap: 5px; font: 500 10px var(--mono); color: var(--text-muted); }
    .proj-dot { width: 6px; height: 6px; border-radius: 2px; flex: none; }
    .state-tag {
      display: inline-flex; align-items: center; gap: 4px;
      font: 500 10px var(--mono); min-width: 46px; justify-content: flex-end;
    }
    .state-dot { width: 5px; height: 5px; border-radius: 50%; }

    /* notification badges (Needs attention) */
    .notif-label { color: #e07a8a; }
    .notif-badge {
      display: inline-flex; align-items: center; justify-content: center;
      min-width: 18px; height: 18px; padding: 0 6px; border-radius: 9px;
      background: #e0556f; color: #fff; font: 500 11px var(--mono); flex: none;
    }
    .notif-audio { color: #e07a8a; font-size: 15px; flex: none; }

    /* history rows */
    .hist-icon {
      width: 26px; height: 26px; border-radius: 7px;
      background: var(--icon-bg);
      display: flex; align-items: center; justify-content: center; flex: none;
      overflow: hidden;
    }
    .hist-icon img { width: 16px; height: 16px; object-fit: contain; display: block; }
    .hist-icon .fallback { font-size: 13px; color: var(--accent); }

    /* google search row */
    .search-icon {
      width: 26px; height: 26px; border-radius: 7px;
      background: var(--icon-bg); color: var(--accent);
      font-size: 13px; display: flex; align-items: center; justify-content: center; flex: none;
    }
    .search-label { flex: 1; font-size: 14px; color: var(--text-sub); }
    .search-label em { font-style: normal; color: var(--text); }

    /* command rows */
    .cmd-row {
      display: flex; align-items: center; gap: 12px;
      padding: 9px 11px; border-radius: 10px; cursor: pointer;
      transition: background 0.08s;
    }
    .cmd-icon {
      width: 26px; height: 26px; border-radius: 7px;
      background: var(--icon-bg); color: var(--accent);
      font-size: 13px; display: flex; align-items: center; justify-content: center; flex: none;
    }
    .cmd-label { flex: 1; font-size: 14px; color: var(--text-sub); }
    .cmd-kbd {
      display: inline-flex; align-items: center; justify-content: center;
      height: 20px; padding: 0 7px; border-radius: 5px;
      background: var(--kbd-bg); border: 1px solid var(--kbd-bdr);
      color: var(--text-muted); font: 500 11px var(--mono); flex: none;
    }

    /* footer */
    .footer-bar {
      display: flex; align-items: center; gap: 18px;
      padding: 10px 17px; border-top: 1px solid var(--border-row);
      font: 500 11px var(--mono); color: var(--text-muted); flex: none;
    }
    .hint { display: flex; align-items: center; gap: 5px; }
    .hint kbd {
      display: inline-flex; align-items: center; justify-content: center;
      min-width: 18px; height: 18px; padding: 0 4px; border-radius: 4px;
      background: var(--kbd-bg); border: 1px solid var(--kbd-bdr);
      color: var(--text-muted); font: 500 11px var(--mono);
    }
    .flex1 { flex: 1; }
    .count { color: var(--text-muted); }
    .hidden { display: none !important; }

    /* sub-mode: inline input prompt (replaces normal search row content) */
    .sub-label {
      font: 500 13px var(--mono); color: var(--accent);
      white-space: nowrap; flex: none;
    }

    /* /merge view */
    .merge-head { display: flex; align-items: center; gap: 10px; padding: 12px 17px 0; }
    .cmd-pill { font: 600 12px var(--mono); color: var(--accent); background: var(--accent-bg); padding: 3px 9px; border-radius: 6px; }
    .herd { display: grid; grid-template-columns: repeat(auto-fill, minmax(12px, 1fr)); gap: 4px; padding: 14px 17px; max-height: 170px; overflow: hidden; }
    .herd i { aspect-ratio: 1; border-radius: 3px; background: var(--c); opacity: .85; transition: opacity .45s ease, transform .45s ease, box-shadow .2s; }
    .herd i.hit { box-shadow: 0 0 0 1.5px #e24b4a; opacity: 1; }
    .herd i.fly { transition: transform .9s cubic-bezier(.45,0,.2,1) var(--d); }
    .herd i.gone { opacity: 0; transform: scale(.2); transition-delay: var(--d); }
    .rules { padding: 12px 17px 14px; border-top: 1px solid var(--border-row); }
    .rules-label { font: 500 10px var(--mono); letter-spacing: 0.14em; text-transform: uppercase; color: var(--text-muted); margin-bottom: 10px; }
    .rule-list { display: flex; flex-wrap: wrap; gap: 6px; }
    .rule { display: inline-flex; align-items: center; gap: 6px; padding: 3px 4px 3px 8px; border-radius: 7px; border: 1px solid rgba(226,75,74,0.35); background: rgba(226,75,74,0.07); font: 500 11.5px var(--mono); color: var(--text-sub); }
    .rule b { font-weight: 500; font-size: 10.5px; color: #f29aa5; }
    .rule button { border: 0; background: transparent; color: var(--text-muted); font-size: 14px; line-height: 1; padding: 2px 4px; cursor: pointer; }
    .rule button:hover { color: var(--text); }
    .rule-none { font: 500 12px var(--mono); color: var(--text-muted); }
    .rule-err { font: 500 11px var(--mono); color: #e2606a; min-height: 14px; margin-top: 8px; }
    .run-btn { display: inline-flex; align-items: center; gap: 6px; border: 0; border-radius: 7px; padding: 5px 11px; background: var(--accent); color: #06231a; font: 600 11.5px var(--mono); cursor: pointer; }
    .run-btn:disabled { opacity: .35; cursor: default; }
    @media (prefers-reduced-motion: reduce) { .herd i, .herd i.fly { transition: none; } }
  `;

  // ── HTML ──────────────────────────────────────────────────────────────────────
  const panel = document.createElement('div');
  panel.id = 'spotlight';
  panel.innerHTML = `
    <div class="search-row">
      <span class="search-glyph">⌕</span>
      <input id="query" type="text" placeholder="Search tabs, history, commands…" autocomplete="off" spellcheck="false">
      <kbd class="esc-hint">esc</kbd>
    </div>
    <div id="results-wrap">
      <div id="notif-section" class="hidden">
        <div class="section-label notif-label">⦿ Needs attention</div>
        <div id="notif-list"></div>
      </div>
      <div id="pinned-section" class="hidden">
        <div class="section-label">📌 Pinned</div>
        <div id="pinned-list"></div>
      </div>
      <div id="tabs-section">
        <div class="section-label" id="tabs-label">Recent tabs</div>
        <div id="tabs-list"></div>
      </div>
      <div id="bookmarks-section" class="hidden">
        <div class="section-label">Bookmarks</div>
        <div id="bookmarks-list"></div>
      </div>
      <div id="history-section" class="hidden">
        <div class="section-label">History</div>
        <div id="history-list"></div>
      </div>
      <div id="search-section" class="hidden">
        <div id="search-list"></div>
      </div>
      <div id="commands-section">
        <div class="section-label">Commands</div>
        <div id="commands-list"></div>
      </div>
    </div>
    <div id="merge-panel" class="hidden">
      <div class="merge-head"><span class="cmd-pill">/merge</span><span class="flex1"></span><span id="merge-count" class="count"></span></div>
      <div id="herd" class="herd" aria-hidden="true"></div>
      <div class="rules">
        <div class="rules-label">Close on merge · saved patterns</div>
        <div id="rule-list" class="rule-list"></div>
        <div id="rule-err" class="rule-err" role="status"></div>
      </div>
    </div>
    <div id="order-panel" class="hidden">
      <div class="merge-head"><span class="cmd-pill">/order</span><span class="flex1"></span><span id="order-count" class="count"></span></div>
      <div id="order-herd" class="herd" aria-hidden="true"></div>
    </div>
    <div class="footer-bar">
      <span class="hint"><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
      <span class="hint"><kbd>↵</kbd> open</span>
      <span class="hint"><kbd>⌃⌫</kbd> delete</span>
      <span class="flex1"></span>
      <span id="result-count" class="count"></span>
    </div>
  `;

  root.appendChild(styleEl);
  root.appendChild(panel);
  document.documentElement.appendChild(host);

  // ── Theme ─────────────────────────────────────────────────────────────────────
  function applyTheme(settings) {
    const theme = settings?.theme || 'system';
    host.dataset.theme = theme;
  }

  // ── Helpers ───────────────────────────────────────────────────────────────────
  function close() {
    if (storageListener) {
      try { chrome.storage.onChanged.removeListener(storageListener); } catch {}
      storageListener = null;
    }
    clearTimeout(historyDebounce);
    host.remove();
    if (framed) parent.postMessage({ type: 'tabosaurus:close' }, '*');
  }

  function enterSubMode(label, onConfirm) {
    subMode = { onConfirm };
    const glyph = root.querySelector('.search-glyph');
    glyph.className = 'sub-label';
    glyph.textContent = label;
    const input = root.getElementById('query');
    input.value = '';
    input.placeholder = '';
    input.focus();
    root.getElementById('results-wrap').classList.add('hidden');
    root.querySelector('.footer-bar').innerHTML =
      '<span class="hint"><kbd>↵</kbd> create</span>' +
      '<span class="hint"><kbd>esc</kbd> cancel</span>';
  }

  function exitSubMode() {
    subMode = null;
    mergeBusy = false;
    root.getElementById('merge-panel').classList.add('hidden');
    root.getElementById('order-panel').classList.add('hidden');
    orderBusy = false;
    const label = root.querySelector('.sub-label');
    if (label) { label.className = 'search-glyph'; label.textContent = '⌕'; }
    const input = root.getElementById('query');
    input.value = '';
    input.placeholder = 'Search tabs, history, commands…';
    query = '';
    root.getElementById('results-wrap').classList.remove('hidden');
    // Restore sections the project picker may have hidden.
    root.getElementById('commands-section').classList.remove('hidden');
    root.getElementById('tabs-label').textContent = 'Recent tabs';
    root.querySelector('.footer-bar').innerHTML =
      '<span class="hint"><kbd>↑</kbd><kbd>↓</kbd> navigate</span>' +
      '<span class="hint"><kbd>↵</kbd> open</span>' +
      '<span class="hint"><kbd>⌃⌫</kbd> delete</span>' +
      '<span class="flex1"></span>' +
      '<span id="result-count" class="count"></span>';
    selIdx = 0;
    updateResults();
  }

  // ── /merge view: herd of tabs, saved close-on-merge patterns, run ───────────
  let mergeBusy = false, mergeNote = '';

  const HERD_COLORS = ['#3a3b42', '#2684ff', '#632ca6', '#d9822b', '#635bff', '#a259ff', '#5d5e66', '#4a154b', '#3f9e52', '#d9483b', '#2d8cff'];
  const hostColor = u => {
    let h = 0, s = u; try { s = new URL(u).hostname; } catch {}
    for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return HERD_COLORS[h % HERD_COLORS.length];
  };
  const mergeRules = () => tabosaurusState?.settings?.mergeCloseUrls || [];
  // Rules are {type, value, enabled} objects; mirrors ruleTest in background.js.
  const testRule = (r, u) => {
    const v = r.value.toLowerCase(), l = u.toLowerCase();
    try {
      if (r.type === 'domain') { const h = new URL(u).hostname.toLowerCase(); return h === v || h.endsWith('.' + v); }
      if (r.type === 'startswith') return l.startsWith(v);
      if (r.type === 'contains') return l.includes(v);
      return new RegExp(r.value).test(u);
    } catch { return false; }
  };
  async function refreshState() {
    try { tabosaurusState = (await sendMsg({ type: 'getState' })).state; } catch {}
  }

  function enterMerge() {
    subMode = { kind: 'merge' };
    mergeNote = '';
    const glyph = root.querySelector('.search-glyph');
    glyph.className = 'sub-label';
    glyph.textContent = 'Close on merge:';
    const input = root.getElementById('query');
    input.value = '';
    input.placeholder = 'Add a regex, ↵ saves · empty ↵ runs /merge';
    input.focus();
    query = '';
    root.getElementById('results-wrap').classList.add('hidden');
    root.getElementById('merge-panel').classList.remove('hidden');
    root.querySelector('.footer-bar').innerHTML =
      '<span id="merge-status"></span><span class="flex1"></span>' +
      '<button type="button" class="run-btn" id="merge-run">Run /merge</button>';
    root.getElementById('merge-run').addEventListener('click', runMerge);
    renderMerge(true);
  }

  async function renderMerge(rebuild) {
    const tabs = Object.values(tabosaurusState?.tabs || {}).filter(t => t.url);
    const rules = mergeRules();
    const herd = root.getElementById('herd');
    const { extraTabs = 0, closeIds = [] } = await sendMsg({ type: 'getDuplicateCount' }) || {};
    if (subMode?.kind !== 'merge' || mergeBusy) return;
    const closing = new Set(closeIds); // exactly what the background will close: duplicates + rule matches
    // Closing tabs go first: the grid is clipped (~270 visible, 500 built), so otherwise they can sit out of view.
    if (rebuild) herd.innerHTML = [...tabs.filter(t => closing.has(t.id)), ...tabs.filter(t => !closing.has(t.id))].slice(0, 500) // shortcut: herd capped at 500 squares, count label stays exact
      .map((t, i) => `<i data-id="${esc(t.id)}" style="--c:${hostColor(t.url)};--d:${(i * 37) % 900}ms" title="${esc(t.url)}"></i>`).join('');
    herd.querySelectorAll('i').forEach(el => el.classList.toggle('hit', !el.classList.contains('gone') && closing.has(el.dataset.id)));
    root.getElementById('merge-count').textContent = `${tabs.length} tabs`;
    root.getElementById('rule-list').innerHTML = rules.map((r, i) =>
      `<span class="rule">${esc(r.value)}<b>${tabs.filter(t => testRule(r, t.url)).length}</b><button type="button" data-rm="${i}" aria-label="Remove pattern ${esc(r.value)}">×</button></span>`
    ).join('') || '<span class="rule-none">No saved patterns. Merge only removes duplicates.</span>';
    root.getElementById('merge-status').textContent = extraTabs ? `${extraTabs} tab${extraTabs === 1 ? '' : 's'} to close` : (mergeNote || 'Nothing to merge');
    root.getElementById('merge-run').disabled = !extraTabs;
  }

  async function addRule(v) {
    const err = root.getElementById('rule-err');
    try { new RegExp(v); } catch { err.textContent = `Not a valid regex: ${v}`; return; }
    err.textContent = '';
    if (!mergeRules().some(r => r.type === 'regex' && r.value === v)) await sendMsg({ type: 'updateSettings', settings: { mergeCloseUrls: [...mergeRules(), { type: 'regex', value: v, enabled: true }] } });
    root.getElementById('query').value = '';
    await refreshState();
    renderMerge();
  }

  async function runMerge() {
    if (mergeBusy || root.getElementById('merge-run').disabled) return;
    mergeBusy = true;
    const from = Object.keys(tabosaurusState.tabs).length;
    const r = await sendMsg({ type: 'mergeDuplicates' });
    await refreshState();
    const left = Object.keys(tabosaurusState.tabs).length;
    root.querySelectorAll('#herd i').forEach(el => { if (!tabosaurusState.tabs[el.dataset.id]) el.classList.add('gone'); });
    mergeNote = `Closed ${r?.merged ?? 0}`;
    root.getElementById('merge-status').textContent = mergeNote;
    const el = root.getElementById('merge-count'), t0 = performance.now();
    const step = now => {
      const p = Math.min(1, (now - t0) / 1100);
      el.textContent = `${Math.round(from - (from - left) * p)} tabs`;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    setTimeout(() => {
      if (subMode?.kind !== 'merge') return;
      // FLIP: drop the closed squares, then glide the survivors into the gaps.
      const herd = root.getElementById('herd'), els = [...herd.children], before = new Map(els.map(e => [e, e.getBoundingClientRect()]));
      els.forEach(e => e.classList.contains('gone') && e.remove());
      const kept = els.filter(e => e.isConnected);
      kept.forEach(e => { const a = before.get(e), b = e.getBoundingClientRect(); e.style.transition = 'none'; e.style.transform = `translate(${a.left - b.left}px, ${a.top - b.top}px)`; e.style.setProperty('--d', '0ms'); });
      herd.getBoundingClientRect(); // commit the start positions
      kept.forEach(e => { e.style.transition = ''; e.classList.add('fly'); e.style.transform = ''; });
      mergeBusy = false;
      renderMerge();
    }, 1150);
  }

  root.getElementById('rule-list').addEventListener('click', async e => {
    const b = e.target.closest('[data-rm]');
    if (!b) return;
    await sendMsg({ type: 'updateSettings', settings: { mergeCloseUrls: mergeRules().filter((_, i) => i !== +b.dataset.rm) } });
    await refreshState();
    renderMerge();
  });

  // ── /order view: the herd, sorted by color with a live shuffle animation ────
  let orderBusy = false;
  const hueOf = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (d < 0.1) return -1; // greys first
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return h * 60;
  };
  const hostOf = u => { try { return new URL(u).hostname; } catch { return u; } };
  // Sort key: color hue, then hostname so same-site tabs sit together.
  const orderCmp = (a, b) => hueOf(hostColor(a.url)) - hueOf(hostColor(b.url)) || hostOf(a.url).localeCompare(hostOf(b.url));
  const liveTabs = () => Object.values(tabosaurusState?.tabs || {}).filter(t => t.url && t.liveTabId != null);

  function enterOrder() {
    subMode = { kind: 'order' };
    orderBusy = false;
    const glyph = root.querySelector('.search-glyph');
    glyph.className = 'sub-label';
    glyph.textContent = 'Order:';
    const input = root.getElementById('query');
    input.value = '';
    input.placeholder = '↵ runs /order';
    input.focus();
    query = '';
    root.getElementById('results-wrap').classList.add('hidden');
    root.getElementById('order-panel').classList.remove('hidden');
    root.querySelector('.footer-bar').innerHTML =
      '<span id="order-status">Colors are scrambled</span><span class="flex1"></span>' +
      '<button type="button" class="run-btn" id="order-run">Run /order</button>';
    root.getElementById('order-run').addEventListener('click', runOrder);
    const tabs = liveTabs();
    root.getElementById('order-count').textContent = `${tabs.length} tabs`;
    root.getElementById('order-herd').innerHTML = tabs.slice(0, 500) // shortcut: herd capped at 500 squares, same as /merge
      .map(t => `<i data-id="${esc(t.id)}" style="--c:${hostColor(t.url)}" title="${esc(t.url)}"></i>`).join('');
  }

  async function runOrder() {
    if (orderBusy) return;
    orderBusy = true;
    root.getElementById('order-run').disabled = true;
    const tabs = liveTabs().sort(orderCmp);
    // FLIP: remember where each square is, reorder the DOM, then glide each one from old to new.
    const herd = root.getElementById('order-herd');
    const els = new Map([...herd.children].map(el => [el.dataset.id, el]));
    const before = new Map([...els].map(([id, el]) => [id, el.getBoundingClientRect()]));
    const sorted = tabs.filter(t => els.has(t.id));
    sorted.forEach(t => herd.appendChild(els.get(t.id)));
    sorted.forEach((t, i) => {
      const el = els.get(t.id), a = before.get(t.id), b = el.getBoundingClientRect();
      el.style.transition = 'none'; // jump to the old spot instantly
      el.style.transform = `translate(${a.left - b.left}px, ${a.top - b.top}px)`;
      el.style.setProperty('--d', `${Math.round(i * 900 / sorted.length)}ms`);
    });
    herd.getBoundingClientRect(); // commit the start positions
    sorted.forEach(t => { const el = els.get(t.id); el.style.transition = ''; el.classList.add('fly'); el.style.transform = ''; });
    root.getElementById('order-status').textContent = 'Sorting…';
    const r = await sendMsg({ type: 'orderTabs', order: tabs.map(t => t.id) });
    setTimeout(() => {
      if (subMode?.kind !== 'order') return;
      root.getElementById('order-status').textContent = r?.ok ? 'Tabs sorted by color' : 'Could not reorder tabs';
    }, 1800);
  }

  // ── Project picker (Switch project) ─────────────────────────────────────────
  function enterProjectPicker() {
    subMode = { kind: 'projectPicker' };
    const glyph = root.querySelector('.search-glyph');
    glyph.className = 'sub-label';
    glyph.textContent = 'Switch to:';
    const input = root.getElementById('query');
    input.value = '';
    input.placeholder = 'Filter projects…';
    input.focus();
    query = '';
    // Show only the project list; hide the other result sections.
    ['notif-section', 'bookmarks-section', 'history-section', 'search-section', 'commands-section']
      .forEach(id => root.getElementById(id).classList.add('hidden'));
    root.getElementById('tabs-section').classList.remove('hidden');
    root.getElementById('tabs-label').textContent = 'Switch to project';
    root.querySelector('.footer-bar').innerHTML =
      '<span class="hint"><kbd>↑</kbd><kbd>↓</kbd> navigate</span>' +
      '<span class="hint"><kbd>↵</kbd> switch</span>' +
      '<span class="hint"><kbd>esc</kbd> cancel</span>';
    selIdx = 0;
    renderProjectPicker();
  }

  function renderProjectPicker() {
    const list = root.getElementById('tabs-list');
    list.innerHTML = '';
    const q = query.trim().toLowerCase();
    const active = tabosaurusState?.viewedProjectId;
    const projs = (tabosaurusState?.projectOrder || [])
      .map(id => tabosaurusState.projects[id])
      .filter(Boolean)
      .filter(p => !(tabosaurusState.shareMode?.on && p.sensitive))
      .filter(p => !q || p.name.toLowerCase().includes(q));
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
    await sendMsg({ type: 'setViewedProject', projectId: projId });
    close();
  }

  function esc(s) {
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function shortUrl(url) {
    try {
      const u = new URL(url || '');
      const path = u.pathname.replace(/\/$/, '');
      return u.hostname + (path.length > 40 ? path.slice(0, 40) + '…' : path);
    } catch { return (url || '').slice(0, 60); }
  }

  function projectName(pid) { return tabosaurusState?.projects?.[pid]?.name || ''; }

  // Returns a favicon <img> if favIconUrl is usable, else a letter-avatar <div>
  function faviconEl(favIconUrl, letter, cb, cf) {
    if (favIconUrl && (favIconUrl.startsWith('https://') || favIconUrl.startsWith('data:'))) {
      const wrap = document.createElement('div');
      wrap.className = 'tab-fav';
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
      return wrap;
    }
    const el = document.createElement('div');
    el.className = 'tab-fav';
    el.style.background = cb;
    el.style.color = cf;
    el.textContent = letter || '?';
    return el;
  }

  // ── Navigation helpers ────────────────────────────────────────────────────────
  function navRows() { return [...root.querySelectorAll('.nav-row')]; }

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
    root.querySelector('.nav-row.selected')?.scrollIntoView({ block: 'nearest' });
  }

  // The results list has a visible scrollbar, so the user can scroll it with
  // the mouse wheel/trackpad without touching selIdx. If that leaves the
  // selected row outside the current view, arrow-key nav must not move
  // relative to that stale index — it'd jump the list to wherever that row
  // happens to be. Re-anchor selIdx to a row that's actually visible first.
  function reanchorSelToView() {
    const wrap = root.getElementById('results-wrap');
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

  // ── Tab results ───────────────────────────────────────────────────────────────
  // Ranking lives in the pure TabosaurusRank module (rank.js, injected just
  // before this file) so it's shared with the popup fallback and can be
  // unit-tested/benchmarked headlessly.
  function getPinnedTabs() {
    if (typeof TabosaurusRank === 'undefined') return [];
    return TabosaurusRank.getPinnedTabs(tabosaurusState);
  }

  function renderPinnedResults(tabs) {
    const section = root.getElementById('pinned-section');
    const list    = root.getElementById('pinned-list');
    list.innerHTML = '';
    if (!tabs.length) { section.classList.add('hidden'); return; }
    section.classList.remove('hidden');
    tabs.forEach(tab => {
      const isLive = tab.liveTabId !== null;
      const proj   = tabosaurusState?.projects?.[tab.projectId];
      const row    = document.createElement('div');
      row.className = 'tab-row nav-row';
      row.dataset.type = 'tab';
      row.dataset.id   = tab.id;
      row.appendChild(faviconEl(tab.favIconUrl, tab.letter, tab.cb, tab.cf));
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
      const unpinBtn = document.createElement('button');
      unpinBtn.className = 'tab-action-btn';
      unpinBtn.title = 'Unpin tab';
      unpinBtn.innerHTML = '📌';
      unpinBtn.addEventListener('click', e => { e.stopPropagation(); unpinTabEntry(tab.id); });
      const closeBtn = document.createElement('button');
      closeBtn.className = 'tab-close';
      closeBtn.title = 'Close tab';
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', e => { e.stopPropagation(); closeTabEntry(tab.id); });
      row.appendChild(body);
      row.appendChild(meta);
      row.appendChild(unpinBtn);
      row.appendChild(closeBtn);
      row.addEventListener('click', () => jumpToTab(tab.id));
      row.addEventListener('mouseenter', () => { if (!mouseHasMoved) return; selIdx = navRows().indexOf(row); highlightSel(); });
      list.appendChild(row);
    });
  }

  function getTabResults() {
    if (typeof TabosaurusRank === 'undefined') return [];
    return TabosaurusRank.getTabResults(tabosaurusState, query, currentProjectId, currentTabEntryId);
  }

  // ── Notification tabs (Needs attention) ────────────────────────────────────────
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
    const section = root.getElementById('notif-section');
    const list    = root.getElementById('notif-list');
    list.innerHTML = '';
    if (!tabs.length) { section.classList.add('hidden'); return; }
    section.classList.remove('hidden');
    tabs.forEach(tab => {
      const proj = tabosaurusState?.projects?.[tab.projectId];
      const row  = document.createElement('div');
      row.className = 'tab-row nav-row';
      row.dataset.type = 'tab';
      row.dataset.id   = tab.id;
      row.appendChild(faviconEl(tab.favIconUrl, tab.letter, tab.cb, tab.cf));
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

  function renderTabResults(tabs) {
    const list = root.getElementById('tabs-list');
    list.innerHTML = '';
    tabs.forEach((tab) => {
      const isLive = tab.liveTabId !== null;
      const proj   = tabosaurusState?.projects?.[tab.projectId];
      const row    = document.createElement('div');
      row.className = 'tab-row nav-row';
      row.dataset.type = 'tab';
      row.dataset.id   = tab.id;
      row.appendChild(faviconEl(tab.favIconUrl, tab.letter, tab.cb, tab.cf));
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
      row.addEventListener('click', () => jumpToTab(tab.id));
      row.addEventListener('mouseenter', () => { if (!mouseHasMoved) return; selIdx = navRows().indexOf(row); highlightSel(); });
      list.appendChild(row);
    });
    root.getElementById('tabs-label').textContent = query.trim()
      ? `Tabs · ${tabs.length} match`
      : 'Recent tabs';
    root.getElementById('result-count').textContent = tabs.length + ' tabs';
  }

  // ── History results ───────────────────────────────────────────────────────────
  async function fetchAndRenderHistory(q, tabUrls) {
    let items = [];
    try {
      const resp = await sendMsg({
        type: 'searchHistory', query: q, maxResults: 8,
      });
      if (query !== q) return; // stale
      const ql = q.toLowerCase();
    const seenUrl   = new Set();
    const seenTitle = new Set();
    items = (resp.results || [])
        .filter(h => {
          if (!h.url) return false;
          if (tabUrls.has(h.url)) return false;
          if (!h.title.toLowerCase().includes(ql) && !h.url.toLowerCase().includes(ql)) return false;
          if (seenUrl.has(h.url)) return false;
          if (seenTitle.has(h.title)) return false;
          seenUrl.add(h.url);
          seenTitle.add(h.title);
          return true;
        })
        .slice(0, 8);
    } catch {}
    renderHistoryResults(items);
    highlightSel();
  }

  function renderHistoryResults(items) {
    const section = root.getElementById('history-section');
    const list    = root.getElementById('history-list');
    list.innerHTML = '';
    if (!items.length) { section.classList.add('hidden'); return; }
    section.classList.remove('hidden');
    items.forEach(item => {
      const row = document.createElement('div');
      row.className    = 'hist-row nav-row';
      row.dataset.type = 'history';
      row.dataset.url  = item.url;

      // Icon: favicon if available, else letter avatar from domain
      const domain = (() => { try { return new URL(item.url).hostname; } catch { return '?'; } })();
      const letter = domain.replace(/^www\./, '').charAt(0).toUpperCase();
      const iconEl = faviconEl(item.favIconUrl, letter, 'rgba(255,255,255,0.08)', 'var(--text-muted)');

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

      row.appendChild(iconEl);
      row.appendChild(body);
      row.appendChild(closeBtn);
      row.addEventListener('click', () => { openUrl(item.url); close(); });
      row.addEventListener('mouseenter', () => { if (!mouseHasMoved) return; selIdx = navRows().indexOf(row); highlightSel(); });
      list.appendChild(row);
    });
  }

  // ── Bookmark results ──────────────────────────────────────────────────────────
  async function fetchAndRenderBookmarks(q, tabUrls) {
    let items = [];
    try {
      const resp = await sendMsg({ type: 'searchBookmarks', query: q, maxResults: 6 });
      if (query !== q) return; // stale
      items = (resp.results || []).filter(b => b.url && !tabUrls.has(b.url)).slice(0, 6);
    } catch {}
    renderBookmarkResults(items);
    highlightSel();
  }

  function renderBookmarkResults(items) {
    const section = root.getElementById('bookmarks-section');
    const list    = root.getElementById('bookmarks-list');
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
      const iconEl = faviconEl(item.favIconUrl, letter, 'rgba(255,255,255,0.08)', 'var(--text-muted)');
      const body = document.createElement('div');
      body.className = 'tab-body';
      body.innerHTML = `
        <div class="tab-title-text">${esc(item.title || item.url)}</div>
        <div class="tab-url-text">${esc(shortUrl(item.url))}</div>`;
      row.appendChild(iconEl);
      row.appendChild(body);
      row.addEventListener('click', () => { openUrl(item.url); close(); });
      row.addEventListener('mouseenter', () => { if (!mouseHasMoved) return; selIdx = navRows().indexOf(row); highlightSel(); });
      list.appendChild(row);
    });
  }

  // ── Google search row ─────────────────────────────────────────────────────────
  function renderSearchRow(q) {
    const section = root.getElementById('search-section');
    const list    = root.getElementById('search-list');
    list.innerHTML = '';
    if (!q.trim()) { section.classList.add('hidden'); return; }
    section.classList.remove('hidden');
    const row = document.createElement('div');
    row.className    = 'nav-row';
    row.dataset.type = 'search';
    row.dataset.query = q;
    row.innerHTML = `
      <div class="search-icon">⌕</div>
      <span class="search-label">Search Google for <em>${esc(q)}</em></span>`;
    row.addEventListener('click', () => { openUrl(`https://www.google.com/search?q=${encodeURIComponent(q)}`); close(); });
    row.addEventListener('mouseenter', () => { if (!mouseHasMoved) return; selIdx = navRows().indexOf(row); highlightSel(); });
    list.appendChild(row);
  }

  // ── Command results ───────────────────────────────────────────────────────────
  function renderCommandResults(cmds) {
    const list = root.getElementById('commands-list');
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

  // ── Update results ────────────────────────────────────────────────────────────
  function updateResults() {
    const trimmed    = query.trim();
    const cmdMode    = trimmed.startsWith('/');
    const sxsEnabled = tabosaurusState?.settings?.openSideBySide !== false;

    root.getElementById('tabs-section').classList.toggle('hidden', cmdMode);

    if (cmdMode) {
      root.getElementById('tabs-list').innerHTML = ''; // stale tab rows are hidden but still .nav-row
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
      root.getElementById('result-count').textContent =
        cmdResults.length + (cmdResults.length === 1 ? ' command' : ' commands');
      selIdx = 0; // always highlight the closest match
      highlightSel();
      return;
    }

    const notifTabs  = getNotificationTabs();
    const notifIds   = new Set(notifTabs.map(t => t.id));
    const pinnedTabs = trimmed ? [] : getPinnedTabs();
    const pinnedIds  = new Set(pinnedTabs.map(t => t.id));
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

    // Clear async sections while query changes
    renderBookmarkResults([]);
    renderHistoryResults([]);

    // After rendering sync rows, clamp selection and highlight
    selIdx = Math.min(selIdx, Math.max(0, navRows().length - 1));
    highlightSel();

    // Async bookmark + history fetch (debounced)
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

  // ── Keyboard navigation ───────────────────────────────────────────────────────
  function handleKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      if (subMode) exitSubMode(); else close();
      return;
    }

    // Merge sub-mode: Enter saves the typed pattern, or runs the merge when empty.
    if (subMode?.kind === 'merge') {
      if (e.key === 'Enter') {
        e.preventDefault();
        const v = root.getElementById('query').value.trim();
        if (v) addRule(v); else runMerge();
      }
      return;
    }

    // Order sub-mode: Enter runs /order.
    if (subMode?.kind === 'order') {
      if (e.key === 'Enter') { e.preventDefault(); runOrder(); }
      return;
    }

    // Project picker sub-mode: arrows navigate, Enter switches.
    if (subMode?.kind === 'projectPicker') {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        reanchorSelToView();
        selIdx = Math.min(selIdx + 1, navRows().length - 1);
        highlightSel(); scrollSelIntoView();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        reanchorSelToView();
        selIdx = Math.max(selIdx - 1, 0);
        highlightSel(); scrollSelIntoView();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const row = navRows()[selIdx];
        if (row?.dataset.type === 'project') pickProject(row.dataset.id);
      }
      return;
    }

    // Freeform sub-mode (e.g. New project): Enter confirms, other nav suppressed.
    if (subMode) {
      if (e.key === 'Enter') {
        e.preventDefault();
        const val = root.getElementById('query').value.trim();
        if (val) subMode.onConfirm(val);
        else exitSubMode();
      }
      return;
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
    if (type === 'tab')           jumpToTab(row.dataset.id);
    else if (type === 'bookmark') { openUrl(row.dataset.url); close(); }
    else if (type === 'history')  { openUrl(row.dataset.url); close(); }
    else if (type === 'search')   { openUrl(`https://www.google.com/search?q=${encodeURIComponent(row.dataset.query)}`); close(); }
    else if (type === 'command')  runCommand(row.dataset.action);
  }

  // ── Actions ───────────────────────────────────────────────────────────────────
  // Brief inline feedback in the footer count, then run `then` (default: close).
  function flash(msg, then = close) {
    root.getElementById('result-count').textContent = msg;
    setTimeout(then, 700);
  }

  async function jumpToTab(tabEntryId) {
    const r = await sendMsg({ type: 'focusTab', tabEntryId });
    if (r?.error === 'hidden-while-sharing') return flash('Hidden while sharing');
    close();
  }

  async function openUrl(url) {
    await sendMsg({ type: 'openUrl', url });
  }

  async function closeTabEntry(tabEntryId) {
    await sendMsg({ type: 'closeTab', tabEntryId });
    try {
      const resp = await sendMsg({ type: 'getState' });
      tabosaurusState = resp.state;
      currentProjectId = resp.currentProjectId ?? null;
      currentTabEntryId = resp.currentTabEntryId ?? null;
    } catch {}
    updateResults();
  }

  async function pinTabEntry(tabEntryId) {
    await sendMsg({ type: 'pinTab', tabEntryId });
    updateResults();
  }

  async function unpinTabEntry(tabEntryId) {
    await sendMsg({ type: 'unpinTab', tabEntryId });
    updateResults();
  }

  async function deleteHistoryEntry(url) {
    await sendMsg({ type: 'deleteHistory', url });
    updateResults();
  }

  async function runCommand(action) {
    switch (action) {
      case 'switchProject':
        enterProjectPicker(); break;
      case 'openDashboard':
        await sendMsg({ type: 'openDashboard' }); close(); break;
      case 'openStats':
        await sendMsg({ type: 'openDashboard', view: 'stats' }); close(); break;
      case 'closeSafely':
        if (confirm('Close all tabs safely? Your projects will be saved.')) {
          await sendMsg({ type: 'closeSafely' }); close();
        }
        break;
      case 'newProject':
        enterSubMode('New project:', async (name) => {
          await sendMsg({ type: 'createProject', name });
          exitSubMode();
        });
        break;
      case 'mergeDuplicates':
        enterMerge();
        break;
      case 'orderTabs':
        enterOrder();
        break;
      case 'sideBySide': {
        await sendMsg({ type: 'splitCurrentTab' });
        close();
        break;
      }
      case 'toggleSensitiveSite': {
        const r = await sendMsg(framed ? { type: 'toggleSensitiveSite' } : { type: 'toggleSensitiveSite', url: location.href });
        flash(r?.ok ? (r.added ? 'Marked sensitive' : 'Unmarked') : 'Not available on this page');
        break;
      }
      case 'toggleShareMode':
        await sendMsg({ type: 'setShareMode', on: !tabosaurusState?.shareMode?.on });
        close();
        break;
      default: break;
    }
  }

  // ── Init ──────────────────────────────────────────────────────────────────────
  async function init() {
    try {
      const resp = await sendMsg({ type: 'getState' });
      tabosaurusState = resp.state;
      currentProjectId = resp.currentProjectId ?? null;
      currentTabEntryId = resp.currentTabEntryId ?? null;
    } catch (e) {
      // If the extension was reloaded while this overlay was open, bail out
      // immediately — the isolated world (and TabosaurusRank) may be gone.
      if (e?.message?.includes('Extension context invalidated')) return;
      tabosaurusState = { projects: {}, projectOrder: [], tabs: {}, settings: {} };
    }
    applyTheme(tabosaurusState?.settings);
    updateResults();

    const input = root.getElementById('query');
    input.focus();

    input.addEventListener('input', () => {
      listFocusMode = false; // typing again means number shortcuts need Tab again
      if (subMode?.kind === 'projectPicker') { query = input.value; selIdx = 0; renderProjectPicker(); return; }
      if (subMode) return; // freeform sub-mode owns the input; don't trigger search
      query = input.value; selIdx = 0; updateResults();
    });

    mouseHasMoved = false;
    host.addEventListener('mousemove', () => { mouseHasMoved = true; }, { once: true });

    panel.addEventListener('mousedown', e => e.stopPropagation());
    host.addEventListener('mousedown', () => close());

    // Trap keyboard events in the window CAPTURE phase so they run before page
    // modals/focus traps (e.g. Jira ticket dialogs listening on document) see
    // them. We run the overlay's own handler here, and keep focus on the input
    // so typing still lands in it. No preventDefault: characters still type.
    const trapKeys = e => {
      if (!document.getElementById(OVERLAY_ID)) {
        ['keydown', 'keyup', 'keypress'].forEach(t => window.removeEventListener(t, trapKeys, true));
        return;
      }
      if (!e.isTrusted) return; // page scripts must not drive Spotlight with synthetic events
      e.stopImmediatePropagation();
      if (e.type !== 'keydown') return;
      if (root.activeElement !== input) input.focus();
      handleKey(e);
    };
    ['keydown', 'keyup', 'keypress'].forEach(t => window.addEventListener(t, trapKeys, true));

    // Re-focus the input if the page steals focus while the overlay is open.
    input.addEventListener('blur', () => {
      requestAnimationFrame(() => {
        if (document.getElementById(OVERLAY_ID)) input.focus();
      });
    });

    storageListener = (changes, area) => {
      try {
        if (area === 'local' && changes.tabosaurusState) {
          tabosaurusState = changes.tabosaurusState.newValue;
          applyTheme(tabosaurusState?.settings);
          if (subMode?.kind === 'merge') { if (!mergeBusy) renderMerge(); } else if (subMode?.kind !== 'order') updateResults();
        }
      } catch (e) {
        if (e?.message?.includes('Extension context invalidated')) close();
      }
    };
    chrome.storage.onChanged.addListener(storageListener);
  }

  init();
})();
