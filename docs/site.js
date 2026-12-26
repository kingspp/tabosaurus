// Tabosaurus site: interactive demos. All data is sample data; nothing leaves the page.
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fav = (l, c) => `<span class="fav" style="background:${c}">${esc(l)}</span>`;

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  const P = {
    'Inbox': '#8a8b92', 'Kafka migration': '#e0a14a', 'AWS infra': '#3a8df0', 'Databricks ETL': '#ec5d6e',
    'Platform API': '#48d49a', 'Payments': '#7c83ff', 'Design review': '#9b6bff',
  };

  // ── Keyboard shortcuts (OS-aware) ──
  const KEYS = {
    mac: { spotlight: ['⌘', '⇧', 'K'], dashboard: ['⌥', '⇧', 'D'], next: ['⌥', '⇧', '.'], prev: ['⌥', '⇧', ','] },
    win: { spotlight: ['Ctrl', 'Shift', 'K'], dashboard: ['Alt', 'Shift', 'D'], next: ['Alt', 'Shift', '.'], prev: ['Alt', 'Shift', ','] },
  };
  const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
  let os = /mac|iphone|ipad/i.test(platform) ? 'mac' : 'win';
  function renderKeys() {
    $$('[data-keys]').forEach(el => { el.innerHTML = KEYS[os][el.dataset.keys].map(k => `<kbd>${esc(k)}</kbd>`).join(''); });
    $$('[data-os]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.os === os)));
  }
  $$('[data-os]').forEach(b => b.addEventListener('click', () => { os = b.dataset.os; renderKeys(); }));
  renderKeys();

  // ── Spotlight ──
  const CURRENT = 'Kafka migration';
  const ITEMS = [
    { t: 'Stripe Dashboard · Payments', u: 'dashboard.stripe.com/payments', k: 'tab', s: 'open', p: 'Payments', f: ['S', '#635bff'] },
    { t: 'Stripe Docs · Accept a payment', u: 'stripe.com/docs/payments/accept-a-payment', k: 'tab', s: 'open', p: 'Payments', f: ['S', '#635bff'] },
    { t: 'Stripe API Reference', u: 'stripe.com/docs/api', k: 'tab', s: 'saved', p: 'Payments', f: ['S', '#635bff'] },
    { t: 'IAM · Roles · kafka-msk-access', u: 'console.aws.amazon.com/iam/home#/roles', k: 'tab', s: 'open', p: 'AWS infra', f: ['A', '#d9822b'] },
    { t: 'PR #2841 · Migrate consumer groups', u: 'github.com/acme/streams/pull/2841', k: 'tab', s: 'open', p: 'Kafka migration', f: ['G', '#3a3b42'] },
    { t: 'kafka-rebalance · Databricks Notebook', u: 'dbc-1a2b.cloud.databricks.com/notebooks/kafka-rebalance', k: 'tab', s: 'open', p: 'Kafka migration', f: ['D', '#d9483b'] },
    { t: 'STRM-219 · Rebalance timeouts · Jira', u: 'acme.atlassian.net/jira/browse/STRM-219', k: 'tab', s: 'open', p: 'Kafka migration', f: ['J', '#2684ff'] },
    { t: 'Kafka 3.x Upgrade Runbook', u: 'acme.atlassian.net/wiki/spaces/ENG/runbook', k: 'tab', s: 'saved', p: 'Kafka migration', f: ['C', '#2684ff'] },
    { t: 'Consumer lag · prod overview', u: 'app.datadoghq.com/dashboard/lag', k: 'tab', s: 'open', p: 'Kafka migration', f: ['D', '#632ca6'] },
    { t: 'PLAT-88 · Rate limiter · Jira', u: 'acme.atlassian.net/jira/browse/PLAT-88', k: 'tab', s: 'saved', p: 'Platform API', f: ['J', '#2684ff'] },
    { t: 'GET /v2/orders · API spec', u: 'platform.acme.dev/docs/orders', k: 'tab', s: 'open', p: 'Platform API', f: ['S', '#3f9e52'] },
    { t: 'MSK · Cluster kafka-prod · Metrics', u: 'console.aws.amazon.com/msk/home#/clusters', k: 'tab', s: 'saved', p: 'AWS infra', f: ['A', '#d9822b'] },
    { t: 'Orders ETL · Databricks job', u: 'dbc-1a2b.cloud.databricks.com/jobs/481', k: 'tab', s: 'open', p: 'Databricks ETL', f: ['D', '#d9483b'] },
    { t: 'Checkout redesign · Figma', u: 'figma.com/file/k3p/checkout', k: 'tab', s: 'open', p: 'Design review', f: ['F', '#a259ff'] },
    { t: 'Stripe Status', u: 'status.stripe.com', k: 'bookmark' },
    { t: 'Apache Kafka documentation', u: 'kafka.apache.org/documentation', k: 'bookmark' },
    { t: 'AWS Health Dashboard', u: 'health.aws.amazon.com', k: 'bookmark' },
    { t: 'Stripe Pricing · Transparent per-transaction', u: 'stripe.com/pricing', k: 'history', ago: '2d ago' },
    { t: 'Cooperative rebalancing in Kafka', u: 'confluent.io/blog/cooperative-rebalancing', k: 'history', ago: '5d ago' },
    { t: 'AWS Pricing Calculator', u: 'calculator.aws/#/estimate', k: 'history', ago: '3d ago' },
    { t: 'Hacker News', u: 'news.ycombinator.com', k: 'history', ago: '1h ago' },
  ];
  const COMMANDS = [
    { t: 'Merge duplicate tabs', d: 'Keep one of each, close tabs matching your saved patterns', run: () => { go('#merge'); setTimeout(runMerge, 700); } },
    { t: 'Switch project', d: 'Make the next project the one you work in', run: () => toast('Now working in AWS infra. New tabs land there.') },
    { t: 'Start Share mode', d: 'Hide sensitive tabs before a call', run: () => { go('#share'); setShare(true); } },
    { t: 'Park this project', d: 'Close its tabs, keep the window layout', run: () => toast('Parked Kafka migration. Restore it any time.') },
    { t: 'Close everything safely', d: 'Snapshot every window, then close all tabs', run: () => toast('Snapshot saved. Every window can be reopened intact.') },
    { t: 'Open dashboard', d: 'Move tabs into projects and prune saved tabs', run: () => go('#organize') },
  ];
  const go = sel => $(sel).scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });

  const input = $('#spot-input'), list = $('#spot-results'), count = $('#spot-count');
  let rows = [], sel = 0;

  function hl(text, words) {
    if (!words.length) return esc(text);
    const low = text.toLowerCase(), marks = new Array(text.length).fill(false);
    for (const w of words) { let i = low.indexOf(w); while (i !== -1) { for (let j = i; j < i + w.length; j++) marks[j] = true; i = low.indexOf(w, i + w.length); } }
    let out = '', open = false;
    for (let i = 0; i < text.length; i++) {
      if (marks[i] !== open) { out += marks[i] ? '<mark>' : '</mark>'; open = marks[i]; }
      out += esc(text[i]);
    }
    return out + (open ? '</mark>' : '');
  }

  // Spotlight's order: open tabs, saved tabs, bookmarks, history
  const SOURCES = [
    ['open', 'Open tabs', 'Jumps to the tab you already have'],
    ['saved', 'Saved tabs', 'Reopens it in its project'],
    ['bookmark', 'Bookmarks', 'Opens it in a new tab'],
    ['history', 'History', 'Opens it in a new tab'],
  ];
  // Each word matches on its own, against title, URL, or project name
  const hit = (it, words) => words.every(w => (it.t + ' ' + it.u + ' ' + (it.p || '')).toLowerCase().includes(w));
  const score = (it, words) => (it.p === CURRENT ? 2 : 0) + (words.some(w => it.t.toLowerCase().includes(w)) ? 1 : 0);
  const bySource = (key, words) => ITEMS.filter(it => (it.s || it.k) === key && hit(it, words)).sort((a, b) => score(b, words) - score(a, words));

  function search(q) {
    const raw = q.trim().toLowerCase();
    if (raw.startsWith('/')) {
      const c = raw.slice(1).trim();
      return { cmd: true, groups: [['Commands', COMMANDS.filter(x => x.t.toLowerCase().includes(c))]] };
    }
    const words = raw.split(/\s+/).filter(Boolean);
    // With no query, show a few of each source so all four are visible
    return { words, groups: SOURCES.map(([key, name], i) => [name, bySource(key, words).slice(0, words.length ? Infinity : [3, 1, 1, 1][i])]).filter(g => g[1].length) };
  }

  function renderSpot() {
    const r = search(input.value), w = r.words || [];
    rows = []; let html = '';
    for (const [name, items] of r.groups) {
      html += `<div class="spot-group" role="presentation">${name}</div>`;
      for (const it of items) {
        const id = 'sr' + rows.length;
        rows.push(it);
        let icon, meta = '', sub;
        if (r.cmd) { icon = `<span class="fav cmd-ico">/</span>`; sub = esc(it.d); }
        else {
          icon = it.k === 'tab' ? fav(it.f[0], it.f[1]) : `<span class="fav ghost">${it.k === 'bookmark' ? '★' : '↺'}</span>`;
          sub = hl(it.u, w);
          if (it.k === 'tab') meta = `<span class="tag" style="--c:${P[it.p]}">${esc(it.p)}</span><span class="state-${it.s}">${it.s === 'open' ? 'Open' : 'Saved'}</span>`;
          if (it.ago) meta = esc(it.ago);
        }
        html += `<div class="spot-row" role="option" id="${id}" data-i="${rows.length - 1}" aria-selected="false">${icon}<div class="row-main"><div class="row-t">${r.cmd ? esc(it.t) : hl(it.t, w)}</div><div class="row-u">${sub}</div></div><div class="row-meta">${meta}</div></div>`;
      }
    }
    list.innerHTML = html || `<div class="spot-empty">No matches in the sample tabs. Try kafka, stripe, or /.</div>`;
    count.textContent = r.cmd ? `${rows.length} command${rows.length === 1 ? '' : 's'}` : `${rows.length} result${rows.length === 1 ? '' : 's'}`;
    select(0);
  }

  function select(i) {
    if (!rows.length) { input.removeAttribute('aria-activedescendant'); return; }
    sel = (i + rows.length) % rows.length;
    $$('.spot-row', list).forEach(el => el.setAttribute('aria-selected', String(+el.dataset.i === sel)));
    const el = $('#sr' + sel);
    input.setAttribute('aria-activedescendant', el.id);
    // Scroll the results box only, never the page
    if (el.offsetTop < list.scrollTop) list.scrollTop = el.offsetTop - 30;
    else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight + 6;
  }

  function activate(i) {
    const it = rows[i];
    if (!it) return;
    if (it.run) { input.value = ''; renderSpot(); it.run(); return; }
    if (it.s === 'open') toast(`Jumped to your open tab: ${it.t}. No duplicate.`);
    else if (it.s === 'saved') toast(`Reopened saved tab in ${it.p}.`);
    else toast(`Opened ${it.u} in a new tab.`);
  }

  input.addEventListener('input', () => { stopAuto(); renderSpot(); });
  input.addEventListener('keydown', e => {
    stopAuto();
    if (e.key === 'ArrowDown') { e.preventDefault(); select(sel + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); select(sel - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); activate(sel); }
    else if (e.key === 'Escape') { if (input.value) { input.value = ''; renderSpot(); } else input.blur(); }
  });
  input.addEventListener('focus', () => { stopAuto(); $('#spot').classList.add('focused'); });
  input.addEventListener('blur', () => $('#spot').classList.remove('focused'));
  list.addEventListener('mousemove', e => { const r = e.target.closest('.spot-row'); if (r && +r.dataset.i !== sel) select(+r.dataset.i); });
  list.addEventListener('mousedown', e => e.preventDefault()); // keep focus in the input
  list.addEventListener('click', e => { const r = e.target.closest('.spot-row'); if (r) { stopAuto(); activate(+r.dataset.i); } });

  // The real shortcut opens the demo here
  document.addEventListener('keydown', e => {
    if (e.shiftKey && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      $('#spot').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
      input.focus(); input.select();
    }
  });

  // Typing demo until the visitor takes over
  let autoOn = !reduced, autoTimer;
  function stopAuto() { if (!autoOn) return; autoOn = false; clearTimeout(autoTimer); input.placeholder = 'Search tabs, projects, commands…'; }
  function autoType(queries, qi = 0, ci = 0) {
    if (!autoOn) return;
    const q = queries[qi % queries.length];
    if (ci <= q.length) {
      input.value = q.slice(0, ci); renderSpot();
      autoTimer = setTimeout(() => autoType(queries, qi, ci + 1), ci === q.length ? 2200 : 85 + Math.random() * 60);
    } else {
      if (rows.length > 1) select(1); // show navigation
      autoTimer = setTimeout(() => { if (!autoOn) return; input.value = ''; renderSpot(); autoTimer = setTimeout(() => autoType(queries, qi + 1, 0), 700); }, 1100);
    }
  }
  renderSpot();
  if (autoOn) autoTimer = setTimeout(() => autoType(['stripe', 'kafka jira', '/merge']), 900);

  // ── Search order demo ──
  const orderEl = $('#order');
  let orderQ = 'stripe';
  function renderOrder() {
    const words = [orderQ];
    orderEl.innerHTML = SOURCES.map(([key, name, action], i) => {
      const items = bySource(key, words);
      const rowsHtml = items.map((it, j) => `<div class="lane-row" style="animation-delay:${i * 280 + j * 70}ms">${it.f ? fav(it.f[0], it.f[1]) : `<span class="fav ghost">${key === 'bookmark' ? '★' : '↺'}</span>`}<span>${hl(it.t, words)}</span></div>`).join('');
      return `<li class="lane lane-${key}" style="animation-delay:${i * 280}ms"><div class="lane-h"><span class="lane-n">${i + 1}</span>${name}<span class="lane-c">${items.length}</span></div><div class="lane-d">↵ ${action}</div>${rowsHtml || '<div class="lane-row none">No match</div>'}</li>`;
    }).join('');
    $$('[data-q]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.q === orderQ)));
  }
  $$('[data-q]').forEach(b => b.addEventListener('click', () => { orderQ = b.dataset.q; renderOrder(); }));
  renderOrder();

  // ── Dashboard demo ──
  const INBOX = [
    ['Kafka 3.x Upgrade Runbook', 'acme.atlassian.net/wiki/runbook', 'Doc', 'C', '#2684ff'],
    ['PR #2841 · Migrate consumer groups', 'github.com/acme/streams/pull/2841', 'Pull request', 'G', '#3a3b42'],
    ['IAM · Roles · kafka-msk-access', 'console.aws.amazon.com/iam/home', 'Console', 'A', '#d9822b'],
    ['Consumer lag · prod overview', 'app.datadoghq.com/dashboard/lag', 'Dashboard', 'D', '#632ca6'],
    ['Kafka 3.x Upgrade Runbook', 'acme.atlassian.net/wiki/runbook#rollback', 'Doc', 'C', '#2684ff'],
    ['Issue #903 · Flaky rebalance test', 'github.com/acme/streams/issues/903', 'Issue', 'G', '#3a3b42'],
    ['MSK · Cluster kafka-prod · Metrics', 'console.aws.amazon.com/msk/home', 'Console', 'A', '#d9822b'],
    ['PR #2841 · Migrate consumer groups', 'github.com/acme/streams/pull/2841/', 'Pull request', 'G', '#3a3b42'],
    ['#kafka-migration · incident thread', 'acme.slack.com/archives/C04X', 'Chat', 'S', '#4a154b'],
    ['Consumer lag · prod overview', 'app.datadoghq.com/dashboard/lag', 'Dashboard', 'D', '#632ca6'],
    ['Migration plan & cutover checklist', 'notion.so/acme/migration-plan', 'Doc', 'N', '#3a3b42'],
  ];
  // Saved tabs: [title, url, kind, letter, color, days since last opened]
  const SAVED = [
    ['Kafka 3.x Upgrade Runbook', 'acme.atlassian.net/wiki/runbook', 'Doc', 'C', '#2684ff', 1],
    ['Q2 offsite agenda', 'docs.google.com/document/d/q2-offsite', 'Doc', 'G', '#4285f4', 143],
    ['Stripe API Reference', 'stripe.com/docs/api', 'Docs', 'S', '#635bff', 3],
    ['Old staging cluster · Grafana', 'grafana.acme.dev/d/staging-old', 'Dashboard', 'G', '#f46800', 211],
    ['MSK · Cluster kafka-prod · Metrics', 'console.aws.amazon.com/msk/home', 'Console', 'A', '#d9822b', 6],
    ['Vendor eval · Kinesis vs MSK', 'acme.atlassian.net/wiki/vendor-eval', 'Doc', 'C', '#2684ff', 97],
    ['Holiday rota 2025', 'notion.so/acme/holiday-rota-2025', 'Doc', 'N', '#3a3b42', 320],
    ['PLAT-88 · Rate limiter · Jira', 'acme.atlassian.net/jira/browse/PLAT-88', 'Ticket', 'J', '#2684ff', 12],
    ['Hackathon ideas', 'notion.so/acme/hackathon', 'Doc', 'N', '#3a3b42', 180],
    ['GET /v2/orders · API spec', 'platform.acme.dev/docs/orders', 'Docs', 'S', '#3f9e52', 2],
  ];
  const STALE = 90; // days
  // Same page if it differs only by #anchor or a trailing slash
  const norm = u => u.replace(/#.*$/, '').replace(/\/$/, '');
  const SRC = { inbox: INBOX, saved: SAVED };
  let data, view = 'inbox', group = 'domain', merged = 0, moved = 0, removed = 0;
  const resetDash = () => {
    data = {};
    for (const v in SRC) data[v] = SRC[v].map(([t, u, k, l, c, age], id) => ({ id, t, u, k, l, c, age, sel: false }));
    merged = moved = removed = 0;
  };
  const viewRows = () => data[view];
  function dups() {
    const seen = new Set(), d = new Set();
    if (view !== 'inbox') return d;
    for (const r of viewRows()) { const n = norm(r.u); if (seen.has(n)) d.add(r.id); else seen.add(n); }
    return d;
  }
  const $move = $('#dash-move');
  function renderDash() {
    const d = dups(), list = viewRows(), sel = list.filter(r => r.sel).length, inbox = view === 'inbox';
    const stale = list.filter(r => r.age >= STALE).length;
    const key = r => group === 'domain' ? r.u.split('/')[0] : group === 'kind' ? r.k : '';
    const groups = new Map();
    for (const r of list) { const k = key(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    let html = '';
    for (const [k, items] of groups) {
      if (k) html += `<div class="dash-group">${esc(k)} <span>${items.length}</span></div>`;
      for (const r of items) {
        const tag = inbox ? `<span class="chip">${esc(r.k)}</span>` : `<span class="chip${r.age >= STALE ? ' dup' : ''}">${r.age >= STALE ? 'stale · ' : ''}opened ${r.age}d ago</span>`;
        html += `<label class="dash-row${r.sel ? ' sel' : ''}" data-id="${r.id}"><input type="checkbox"${r.sel ? ' checked' : ''} aria-label="Select ${esc(r.t)}">${fav(r.l, r.c)}<div class="row-main"><div class="row-t">${esc(r.t)}</div><div class="row-u">${esc(r.u)}</div></div>${d.has(r.id) ? '<span class="chip dup">duplicate</span>' : ''}${tag}</label>`;
      }
    }
    $('#dash-list').innerHTML = html || `<div class="spot-empty">${inbox ? 'Inbox zero. Nice.' : 'Nothing saved.'}</div>`;
    $('#dash-sub').textContent = inbox ? `${list.length} unfiled tabs` : `${list.length} saved tabs`;
    const done = (inbox ? [merged && `${merged} merged`, moved && `${moved} moved`] : [removed && `${removed} removed`]).filter(Boolean);
    $('#dash-status').innerHTML = `<span style="color:var(--green)">●</span> Local · ${inbox ? `${d.size} duplicate${d.size === 1 ? '' : 's'}` : `${stale} stale`}${done.length ? ' · ' + done.join(' · ') : ''}${sel ? ` · ${sel} selected` : ''}`;
    $('#dash-merge').hidden = !inbox; $('#dash-merge').disabled = !d.size;
    $('#dash-stale').hidden = inbox; $('#dash-stale').disabled = !stale;
    $move.hidden = !inbox; $move.disabled = !sel;
    $move.options[0].textContent = sel ? `Move ${sel} to project…` : 'Move to project…';
    $('#dash-close').disabled = !sel;
    $('#dash-close').textContent = inbox ? (sel ? `Close ${sel} selected` : 'Close selected') : (sel ? `Remove ${sel} saved` : 'Remove selected');
    $('#dash-reset').hidden = !(merged || moved || removed) && Object.keys(SRC).every(v => data[v].length === SRC[v].length);
    $$('[data-group]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.group === group)));
    $$('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  }
  function removeRows(ids, after) {
    ids.forEach(id => { const el = $(`.dash-row[data-id="${id}"]`); if (el) el.classList.add('leaving'); });
    setTimeout(() => { data[view] = viewRows().filter(r => !ids.has(r.id)); after(); renderDash(); }, reduced ? 0 : 320);
  }
  const selected = () => new Set(viewRows().filter(r => r.sel).map(r => r.id));
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  function dashMerge() {
    const d = dups();
    if (!d.size) { toast('No duplicates left to merge.'); return; }
    removeRows(d, () => { merged += d.size; toast(`Merged ${plural(d.size, 'duplicate tab')}.`); });
  }
  $move.innerHTML = '<option value="">Move to project…</option>' + Object.keys(P).filter(p => p !== 'Inbox').map(p => `<option>${esc(p)}</option>`).join('');
  $move.addEventListener('change', () => {
    const p = $move.value, ids = selected();
    $move.value = '';
    if (!p || !ids.size) return;
    removeRows(ids, () => { moved += ids.size; toast(`Moved ${plural(ids.size, 'tab')} to ${p}.`); });
  });
  $('#dash-list').addEventListener('change', e => {
    const row = e.target.closest('.dash-row'); if (!row) return;
    const r = viewRows().find(x => x.id === +row.dataset.id); r.sel = e.target.checked; renderDash();
  });
  $('#dash-merge').addEventListener('click', dashMerge);
  $('#dash-stale').addEventListener('click', () => { viewRows().forEach(r => { r.sel = r.age >= STALE; }); renderDash(); });
  $('#dash-close').addEventListener('click', () => {
    const ids = selected(), inbox = view === 'inbox';
    removeRows(ids, () => {
      if (!inbox) removed += ids.size;
      toast(inbox ? `Closed ${plural(ids.size, 'tab')}.` : `Removed ${plural(ids.size, 'saved tab')}.`);
    });
  });
  $('#dash-reset').addEventListener('click', () => { resetDash(); renderDash(); });
  $$('[data-group]').forEach(b => b.addEventListener('click', () => { group = b.dataset.group; renderDash(); }));
  $$('[data-view]').forEach(b => b.addEventListener('click', () => { view = b.dataset.view; renderDash(); }));
  resetDash(); renderDash();

  // ── /merge demo ──
  const DEFAULT_RULES = ['^chrome://newtab', 'zoom\\.us/j/', 'accounts\\.google\\.com/signin'];
  const HERD_POOL = [
    ['https://github.com/acme/streams/pull/2841', '#3a3b42'], ['https://github.com/acme/streams/issues/903', '#3a3b42'], ['https://github.com/acme/streams/issues/911', '#3a3b42'],
    ['https://acme.atlassian.net/jira/browse/STRM-219', '#2684ff'], ['https://acme.atlassian.net/jira/browse/PLAT-88', '#2684ff'], ['https://acme.atlassian.net/wiki/spaces/ENG/runbook', '#2684ff'],
    ['https://app.datadoghq.com/dashboard/lag', '#632ca6'], ['https://dbc-1a2b.cloud.databricks.com/jobs/481', '#d9483b'], ['https://dbc-1a2b.cloud.databricks.com/notebooks/kafka-rebalance', '#d9483b'],
    ['https://console.aws.amazon.com/iam/home', '#d9822b'], ['https://console.aws.amazon.com/msk/home', '#d9822b'], ['https://dashboard.stripe.com/payments', '#635bff'],
    ['https://stripe.com/docs/api', '#635bff'], ['https://figma.com/file/k3p/checkout', '#a259ff'], ['https://notion.so/acme/migration-plan', '#5d5e66'],
    ['https://acme.slack.com/archives/C04X', '#4a154b'], ['https://kafka.apache.org/documentation', '#5d5e66'], ['https://platform.acme.dev/docs/orders', '#3f9e52'],
  ];
  const HERD_JUNK = [n => ['chrome://newtab/', '#2a2b31'], n => [`https://zoom.us/j/88${1000 + n}`, '#2d8cff'], n => [`https://accounts.google.com/signin/v2?flow=${n}`, '#4285f4']];
  let herd, rules, mergedOnce;
  function resetHerd() {
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647; // fixed seed: same herd every visit
    herd = Array.from({ length: 320 }, (_, n) => {
      const [u, c] = rnd() < 0.2 ? HERD_JUNK[Math.floor(rnd() * 3)](n) : HERD_POOL[Math.floor(rnd() * HERD_POOL.length)];
      const r = rnd();
      return { u: u + (u.startsWith('https') ? (r < 0.25 ? '#overview' : r < 0.4 ? '/' : '') : ''), c, gone: false, delay: Math.round(rnd() * 900) };
    });
    rules = rules || [...DEFAULT_RULES]; mergedOnce = false;
    $('#herd').innerHTML = herd.map((t, i) => `<i style="--c:${t.c};--d:${t.delay}ms" data-i="${i}" title="${esc(t.u)}"></i>`).join('');
    renderRules();
  }
  const matcher = () => { const res = rules.map(r => new RegExp(r)); return u => res.some(r => r.test(u)); };
  function renderRules() {
    const m = matcher(), live = herd.filter(t => !t.gone), rest = live.filter(t => !m(t.u));
    $('#rule-list').innerHTML = rules.map((r, i) => `<span class="rule"><code>${esc(r)}</code><span class="rule-n">${live.filter(t => new RegExp(r).test(t.u)).length}</span><button type="button" data-rm="${i}" aria-label="Remove pattern ${esc(r)}">×</button></span>`).join('') || '<span class="rule-none">No saved patterns. Merge only removes duplicates.</span>';
    $$('#herd i').forEach(el => el.classList.toggle('hit', !herd[el.dataset.i].gone && m(herd[el.dataset.i].u)));
    $('#merge-count').textContent = `${live.length} tabs open`;
    $('#merge-status').textContent = mergedOnce ? $('#merge-status').textContent : `${rest.length - new Set(rest.map(t => norm(t.u))).size} duplicates · ${live.length - rest.length} match a pattern`;
    $('#merge-reset').hidden = !mergedOnce;
  }
  // After the fade-out, drop the closed squares and glide the survivors into the gaps (FLIP).
  function compactHerd() {
    const els = $$('#herd i'), before = new Map(els.map(e => [e, e.getBoundingClientRect()]));
    els.forEach(e => e.classList.contains('gone') && e.remove());
    const kept = els.filter(e => e.isConnected);
    if (reduced) return;
    kept.forEach(e => { const a = before.get(e), b = e.getBoundingClientRect(); e.style.transition = 'none'; e.style.transform = `translate(${a.left - b.left}px, ${a.top - b.top}px)`; });
    $('#herd').getBoundingClientRect(); // commit the start positions
    kept.forEach(e => { e.style.transition = ''; e.classList.add('fly'); e.style.transform = ''; });
  }
  function runMerge() {
    const m = matcher(), seen = new Set();
    let dup = 0, pat = 0;
    for (const t of herd) {
      if (t.gone) continue;
      if (m(t.u)) { t.gone = true; pat++; continue; } // saved patterns close outright, no dedupe
      const k = norm(t.u);
      if (seen.has(k)) { t.gone = true; dup++; } else seen.add(k);
    }
    if (!dup && !pat) { toast('Nothing left to merge.'); return; }
    const left = herd.filter(t => !t.gone).length, from = left + dup + pat, el = $('#merge-count'), t0 = performance.now();
    $$('#herd i').forEach(i => { if (herd[i.dataset.i].gone) i.classList.add('gone'); });
    const step = now => { const p = Math.min(1, (now - t0) / 1100); el.textContent = `${Math.round(from - (from - left) * p)} tabs open`; if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
    mergedOnce = true;
    $('#merge-status').textContent = `Closed ${dup + pat}: ${dup} duplicates, ${pat} matched a pattern`;
    setTimeout(() => { compactHerd(); renderRules(); }, reduced ? 0 : 1150);
    toast(`/merge closed ${dup + pat} tabs. ${left} left.`);
  }
  $('#rule-add').addEventListener('submit', e => {
    e.preventDefault();
    const v = $('#rule-input').value.trim();
    // Same rule as the extension: patterns that don't compile are not saved
    try { if (!v) return; new RegExp(v); } catch { $('#rule-err').textContent = `Not a valid regex: ${v}`; return; }
    $('#rule-err').textContent = '';
    if (!rules.includes(v)) rules.push(v);
    $('#rule-input').value = ''; renderRules();
  });
  $('#rule-list').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) { rules.splice(+b.dataset.rm, 1); renderRules(); } });
  $('#merge-run').addEventListener('click', runMerge);
  $('#merge-reset').addEventListener('click', resetHerd);
  resetHerd();

  // ── Share mode demo ──
  const SHARE = [
    ['PR #2841 · Migrate consumer groups', 'Kafka migration', 'G', '#3a3b42', false],
    ['Payroll · Q4 compensation', 'People ops', 'W', '#f38b00', true],
    ['MSK · Cluster kafka-prod', 'AWS infra', 'A', '#d9822b', false],
    ['Business banking · Accounts', 'sensitive site', 'B', '#1a5fb4', true],
    ['Stripe Dashboard · Payments', 'Payments', 'S', '#635bff', false],
    ['Performance review notes', 'People ops', 'D', '#2684ff', true],
  ];
  const sensitiveCount = SHARE.filter(s => s[4]).length;
  $('#share-list').innerHTML = SHARE.map(([t, p, l, c, s]) => `<div class="share-row${s ? ' sensitive' : ''}"><div>${fav(l, c)}<span class="row-main row-t">${esc(t)}</span><span class="tag" style="--c:${s ? 'var(--live)' : P[p] || '#8a8b92'}">${esc(p)}</span></div></div>`).join('');
  function setShare(on) {
    $('#share-demo').classList.toggle('on', on);
    $('#share-toggle').setAttribute('aria-checked', String(on));
    $('#share-label').textContent = on ? 'Share mode on' : 'Share mode off';
    $('#share-note').textContent = on
      ? `${sensitiveCount} sensitive tabs hidden from Spotlight and the dashboard.`
      : 'Red favicons mark sensitive tabs. Turn on Share mode before a call.';
  }
  $('#share-toggle').addEventListener('click', () => setShare($('#share-toggle').getAttribute('aria-checked') !== 'true'));
  setShare(false);

  // ── Copy buttons ──
  $$('[data-copy]').forEach(b => b.addEventListener('click', async () => {
    const label = b.innerHTML;
    try { await navigator.clipboard.writeText(b.dataset.copy); b.innerHTML = `${esc(b.dataset.copy)} <span class="ok">✓ copied</span>`; }
    catch { toast(`Copy this into the address bar: ${b.dataset.copy}`); return; }
    setTimeout(() => { b.innerHTML = label; }, 1800);
  }));

  // ── Before / after: hunting the tab strip vs. one Spotlight query ──
  // the same 48 tabs: favicons in the horizontal strip, grouped by project in the vertical rail
  const tabbed = ITEMS.filter(it => it.f), vsTabs = Array.from({ length: 48 }, (_, i) => tabbed[(i * 5) % tabbed.length]);
  const strip = $('#vs-strip');
  strip.innerHTML = vsTabs.map(it => `<span style="--c:${it.f[1]}"></span>`).join('');
  // the active Stripe tab sits in the overflow, out of sight: Spotlight still finds it
  $('#vs-rail').innerHTML = Object.keys(P).map(p => vsTabs.filter(it => it.p === p)).filter(g => g.length)
    .map(g => `<span class="br-grp" style="--c:${P[g[0].p]}">${g.map(it => fav(...it.f)).join('')}</span>`).join('');
  const stripTabs = $$('span', strip), vsSpot = $('#vs-spot'), vsQ = $('#vs-q'), vsHits = $('#vs-hits'), vsChecked = $('#vs-checked');
  // suggestions narrow with each keystroke and settle on Stripe by "str"
  const VS_STEPS = {
    s: ['STRM-219 · Rebalance timeouts · Jira', 'GET /v2/orders · API spec', 'MSK · Cluster kafka-prod · Metrics'],
    st: ['STRM-219 · Rebalance timeouts · Jira', 'Stripe Docs · Accept a payment', 'Stripe Dashboard · Payments'],
    str: ['Stripe Dashboard · Payments', 'Stripe Docs · Accept a payment', 'STRM-219 · Rebalance timeouts · Jira'],
  };
  function vsType(q) {
    vsQ.textContent = q;
    vsHits.innerHTML = (VS_STEPS[q] || []).map((t, i) => {
      const it = ITEMS.find(x => x.t === t);
      return `<div class="br-hit${i ? '' : ' sel'}">${fav(...it.f)}<span>${hl(t, [q])}</span>${i ? '' : '<kbd>↵</kbd>'}</div>`;
    }).join('');
  }
  if (reduced) {
    vsChecked.textContent = '23'; vsType('str'); vsSpot.classList.add('on');
  } else {
    let tick = 0, checked = 0;
    setInterval(() => {
      // 24-tick cycle at 250ms: the hunt never ends; Spotlight opens, types s·t·r, presses Enter, closes
      const t = tick++ % 24;
      stripTabs.forEach(s => s.classList.remove('peek'));
      stripTabs[(tick * 7) % stripTabs.length].classList.add('peek');
      vsChecked.textContent = String(++checked);
      vsSpot.classList.toggle('on', t >= 2 && t < 20);
      if (t === 2) vsType('');
      if (t === 5) vsType('s');
      if (t === 7) vsType('st');
      if (t === 9) vsType('str');
      vsSpot.classList.toggle('go', t >= 16 && t < 20);
    }, 250);
  }

  // ── Scroll reveal + stat count-up ──
  function countUp(el) {
    const end = parseFloat(el.dataset.count), dec = +(el.dataset.dec || 0), t0 = performance.now(), dur = 1200;
    const step = now => {
      const p = Math.min(1, (now - t0) / dur), v = end * (1 - Math.pow(1 - p, 3));
      el.textContent = v.toFixed(dec);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  if ('IntersectionObserver' in window && !reduced) {
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return;
      e.target.classList.add('in');
      if (e.target === orderEl) renderOrder(); // replay the cascade once it's visible
      $$('[data-count]', e.target).forEach(countUp);
      io.unobserve(e.target);
    }), { threshold: 0.15 });
    $$('.reveal').forEach(el => io.observe(el));
  } else {
    $$('.reveal').forEach(el => el.classList.add('in'));
  }
})();
