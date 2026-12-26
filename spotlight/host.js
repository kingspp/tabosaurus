// spotlight/host.js — content script: toggles the Spotlight iframe (spotlight/frame.html).
// Keeps keystrokes, favicon and font loads out of the host page's reach.
(function () {
  'use strict';
  const ID = '__tabosaurus_spotlight__';
  const existing = document.getElementById(ID);
  if (existing) { existing.__tabosaurusCleanup?.(); existing.remove(); return; }

  const prev = document.activeElement;
  const f = document.createElement('iframe');
  f.id = ID;
  f.src = chrome.runtime.getURL('spotlight/frame.html');
  const styles = {
    position: 'fixed', inset: '0', width: '100%', height: '100%', border: '0', margin: '0',
    'z-index': '2147483647', display: 'block', 'color-scheme': 'normal',
    // Blur must live here: backdrop-filter inside the frame cannot see the page.
    background: 'rgba(0,0,0,0.45)', 'backdrop-filter': 'blur(6px)', '-webkit-backdrop-filter': 'blur(6px)',
  };
  for (const k in styles) f.style.setProperty(k, styles[k], 'important');

  function onMessage(e) {
    if (e.source !== f.contentWindow || e.data?.type !== 'tabosaurus:close') return;
    window.removeEventListener('message', onMessage);
    f.remove();
    try { if (prev && prev.isConnected && prev.focus) prev.focus(); } catch {}
  }
  window.addEventListener('message', onMessage);
  f.__tabosaurusCleanup = () => window.removeEventListener('message', onMessage);
  f.addEventListener('load', () => { f.focus(); f.contentWindow.focus(); });
  document.documentElement.appendChild(f);
})();
