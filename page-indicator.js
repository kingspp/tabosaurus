// page-indicator.js — Tabosaurus on-page active-project indicator.
// A small corner pill, injected into every top-level page, that shows which
// project you're currently working in. Collapses to a colored dot; expands to
// the full name on hover and briefly whenever the active project changes.
// All-local, reads a small payload from chrome.storage.session (see background.js syncPageIndicator).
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

  // ── Render from the tiny indicator payload (chrome.storage.session) ──────
  // Deliberately NOT the full state in storage.local: this script runs in every
  // tab, and listening there woke every renderer on every background save.
  function apply(ind) {
    if (!ind?.enabled || !ind.name) { if (host) host.style.display = 'none'; return; }

    build();
    host.style.display = '';
    dot.style.background = ind.color || '#8b8d98';
    label.textContent = ind.name;
    pill.title = `Tabosaurus — working in ${ind.name} (click to switch)`;

    // Briefly expand when the active project changes.
    if (lastProjectId !== null && lastProjectId !== ind.projectId) flash();
    lastProjectId = ind.projectId;
  }

  function load() {
    try {
      chrome.storage.session.get('tabosaurusIndicator', (res) => {
        if (chrome.runtime?.lastError) return;
        apply(res?.tabosaurusIndicator);
      });
    } catch {}
  }

  // Live updates — session area only, so full-state saves don't reach here.
  try {
    chrome.storage.session.onChanged.addListener((changes) => {
      if (changes.tabosaurusIndicator) apply(changes.tabosaurusIndicator.newValue);
    });
  } catch {}

  load();

  // ── Sensitive-tab favicon marker ───────────────────────────────────────────
  // Background tells us (getTabMarker / tabosaurusMarker push) whether this tab
  // is sensitive. If so, swap the site's favicon for a red square and keep it
  // that way. No storage.local listener — messages only (see top-of-file note).
  const MARK_HREF = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
    '<rect width="32" height="32" rx="6" fill="#E24B4A"/></svg>');
  let markLink = null, markObs = null, stash = [];

  // Remove site icons (stash them), make sure ours is present. Our own edits
  // happen while the observer is disconnected, so they can't re-trigger it.
  function assertMarker() {
    const head = document.head;
    if (!markLink || !head) return;
    markObs.disconnect();
    // Keep only the latest site icons: sites that refresh their favicon on a
    // timer (unread counts) would otherwise grow the stash without bound.
    const removed = [];
    for (const l of head.querySelectorAll('link[rel~="icon"]')) {
      if (l !== markLink) { removed.push(l); l.remove(); }
    }
    if (removed.length) stash = removed;
    if (markLink.getAttribute('href') !== MARK_HREF) markLink.setAttribute('href', MARK_HREF);
    if (markLink.parentNode !== head) head.appendChild(markLink);
    markObs.observe(head, { childList: true, subtree: true, attributes: true, attributeFilter: ['rel', 'href'] });
  }

  function setMarker(on) {
    if (!document.head) return; // shortcut: no <head> yet (rare at document_idle); next push retries
    if (on) {
      if (markLink) return; // idempotent
      markLink = document.createElement('link');
      markLink.rel = 'icon';
      markObs = new MutationObserver(assertMarker);
      assertMarker();
    } else {
      if (!markLink) return;
      markObs.disconnect();
      markObs = null;
      markLink.remove();
      markLink = null;
      for (const l of stash) if (!l.isConnected) document.head.appendChild(l);
      stash = [];
    }
  }

  try {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg?.type === 'tabosaurusMarker') setMarker(!!msg.sensitive);
    });
  } catch {}

  try {
    chrome.runtime.sendMessage({ type: 'getTabMarker' }, (res) => {
      if (chrome.runtime?.lastError) return; // worker asleep / extension reloaded
      if (res?.ok) setMarker(!!res.sensitive);
    });
  } catch {}
})();
