// page-indicator.js — Tabosaurus on-page active-project indicator.
// A small corner pill, injected into every top-level page, that shows which
// project you're currently working in. Collapses to a colored dot; expands to
// the full name on hover and briefly whenever the active project changes.
// All-local, reads state straight from chrome.storage.local.
(function () {
  'use strict';

  // Top frame only — never render inside iframes.
  if (window.top !== window) return;

  const HOST_ID = '__tabosaurus_page_indicator__';
  if (document.getElementById(HOST_ID)) return;

  let host, root, pill, dot, label;
  let collapseTimer = null;
  let lastProjectId = null;
  let built = false;

  // ── Build the shadow-DOM pill (once) ───────────────────────────────────────
  function build() {
    if (built) return;
    built = true;

    host = document.createElement('div');
    host.id = HOST_ID;
    Object.assign(host.style, {
      position: 'fixed', right: '14px', bottom: '14px',
      zIndex: '2147483646', // just under the Spotlight overlay
      width: 'auto', height: 'auto', margin: '0', padding: '0',
    });
    root = host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = `
      .pill {
        display: inline-flex; align-items: center; gap: 0;
        max-width: 14px; height: 14px; padding: 0;
        border-radius: 999px;
        background: rgba(20,20,24,0.92);
        box-shadow: 0 2px 10px rgba(0,0,0,0.35);
        backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
        cursor: pointer; overflow: hidden;
        font: 600 12px system-ui,-apple-system,Segoe UI,sans-serif;
        color: #fff; user-select: none;
        transition: max-width .22s ease, padding .22s ease, height .22s ease;
      }
      .dot {
        width: 10px; height: 10px; border-radius: 50%;
        flex: none; margin: 2px;
        box-shadow: 0 0 0 2px rgba(255,255,255,0.12) inset;
      }
      .label {
        white-space: nowrap; opacity: 0;
        padding-right: 0; transition: opacity .18s ease, padding .22s ease;
      }
      /* Expanded: hover, or .show flash on project change */
      .pill:hover, .pill.show {
        max-width: 240px; height: 22px; padding: 0 4px;
      }
      .pill:hover .label, .pill.show .label {
        opacity: 1; padding-right: 6px;
      }
      .pill:hover .dot, .pill.show .dot { margin: 6px 4px 6px 6px; }
    `;
    root.appendChild(style);

    pill = document.createElement('div');
    pill.className = 'pill';
    dot = document.createElement('span');
    dot.className = 'dot';
    label = document.createElement('span');
    label.className = 'label';
    pill.appendChild(dot);
    pill.appendChild(label);
    root.appendChild(pill);

    pill.addEventListener('click', () => {
      try { chrome.runtime.sendMessage({ type: 'openSpotlight' }); } catch {}
    });

    (document.documentElement || document.body).appendChild(host);
  }

  function flash() {
    if (!pill) return;
    pill.classList.add('show');
    clearTimeout(collapseTimer);
    collapseTimer = setTimeout(() => pill.classList.remove('show'), 1600);
  }

  // ── Render from state ──────────────────────────────────────────────────────
  function apply(stateObj) {
    const enabled = stateObj?.settings?.pageIndicator !== false; // default on
    if (!enabled) { if (host) host.style.display = 'none'; return; }

    const pid  = stateObj?.viewedProjectId || 'inbox';
    const proj = stateObj?.projects?.[pid];
    if (!proj) { if (host) host.style.display = 'none'; return; }

    build();
    host.style.display = '';
    dot.style.background = proj.color || '#8b8d98';
    label.textContent = proj.name;
    pill.title = `Tabosaurus — working in ${proj.name} (click to switch)`;

    // Briefly expand when the active project changes.
    if (lastProjectId !== null && lastProjectId !== pid) flash();
    lastProjectId = pid;
  }

  function load() {
    try {
      chrome.storage.local.get('tabosaurusState', (res) => {
        if (chrome.runtime?.lastError) return;
        apply(res?.tabosaurusState);
      });
    } catch {}
  }

  // Live updates when the background saves new state.
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.tabosaurusState) {
        apply(changes.tabosaurusState.newValue);
      }
    });
  } catch {}

  load();
})();
