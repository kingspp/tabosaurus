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
    { t: 'Orders ETL · Databricks job', u: 'dbc-1a2b.cloud.databricks.com/jobs/481', k: 'tab', s: 'open', p: 'Databricks ETL', f: ['D', '#d9483b'] },
    { t: 'Checkout redesign · Figma', u: 'figma.com/file/k3p/checkout', k: 'tab', s: 'open', p: 'Design review', f: ['F', '#a259ff'] },
    { t: 'Stripe Status', u: 'status.stripe.com', k: 'bookmark' },
    { t: 'Apache Kafka documentation', u: 'kafka.apache.org/documentation', k: 'bookmark' },
    { t: 'AWS Health Dashboard', u: 'health.aws.amazon.com', k: 'bookmark' },
    { t: 'Stripe Pricing · Transparent per-transaction', u: 'stripe.com/pricing', k: 'history', ago: '2d ago' },
    { t: 'Cooperative rebalancing in Kafka', u: 'confluent.io/blog/cooperative-rebalancing', k: 'history', ago: '5d ago' },
    { t: 'Hacker News', u: 'news.ycombinator.com', k: 'history', ago: '1h ago' },
  ];
  const COMMANDS = [
    { t: 'Merge duplicates', d: 'Close duplicate tabs, keep one of each', run: () => { go('#dashboard'); setTimeout(dashMerge, 500); } },
    { t: 'Switch project', d: 'Make the next project the one you work in', run: () => { go('#projects'); nextProject(); } },
    { t: 'Start Share mode', d: 'Hide sensitive tabs before a call', run: () => { go('#share'); setShare(true); } },
    { t: 'Park this project', d: 'Close its tabs, keep the window layout', run: () => toast('Parked Kafka migration. Restore it any time.') },
    { t: 'Close everything safely', d: 'Snapshot every window, then close all tabs', run: () => toast('Snapshot saved. Every window can be reopened intact.') },
    { t: 'Open dashboard', d: 'Review the Inbox and clean up', run: () => go('#dashboard') },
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

  function search(q) {
    const raw = q.trim().toLowerCase();
    if (raw.startsWith('/')) {
      const c = raw.slice(1).trim();
      return { cmd: true, groups: [['Commands', COMMANDS.filter(x => x.t.toLowerCase().includes(c))]] };
    }
    const words = raw.split(/\s+/).filter(Boolean);
    // Each word matches on its own, against title, URL, or project name
    const hit = it => words.every(w => (it.t + ' ' + it.u + ' ' + (it.p || '')).toLowerCase().includes(w));
    const score = it => (it.s === 'open' ? 4 : 0) + (it.p === CURRENT ? 2 : 0) + (words.some(w => it.t.toLowerCase().includes(w)) ? 1 : 0);
    if (!words.length) {
      const recent = ITEMS.filter(i => i.s === 'open').sort((a, b) => score(b) - score(a)).slice(0, 7);
      return { words, groups: [['Recent tabs', recent]] };
    }
    const m = ITEMS.filter(hit);
    return {
      words,
      groups: [
        ['Tabs', m.filter(i => i.k === 'tab').sort((a, b) => score(b) - score(a))],
        ['Bookmarks', m.filter(i => i.k === 'bookmark')],
        ['History', m.filter(i => i.k === 'history')],
      ].filter(g => g[1].length),
    };
  }

  function renderSpot() {
    const r = search(input.value), w = r.words || [];
    rows = []; let html = '';
    for (const [name, items] of r.groups) {
      const n = name === 'Tabs' ? ` · ${items.length} match` : '';
      html += `<div class="spot-group" role="presentation">${name}${n}</div>`;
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
    const tabs = rows.filter(x => x.k === 'tab').length;
    count.textContent = r.cmd ? `${rows.length} commands` : `${tabs} tab${tabs === 1 ? '' : 's'}`;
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
  if (autoOn) autoTimer = setTimeout(() => autoType(['stripe', 'kafka jira', '/']), 900);

  // ── Sidebar demo ──
  const RAIL = {
    'Inbox': [['Hacker News', 'Y', '#ff6600'], ['Weather · Boston', 'W', '#3a8df0']],
    'Kafka migration': [['PR #2841 · Migrate consumer groups', 'G', '#3a3b42'], ['kafka-rebalance · Notebook', 'D', '#d9483b'], ['STRM-219 · Rebalance timeouts', 'J', '#2684ff'], ['Consumer lag · prod', 'D', '#632ca6']],
    'AWS infra': [['IAM · Roles', 'A', '#d9822b'], ['MSK · kafka-prod', 'A', '#d9822b'], ['CloudWatch · alarms', 'A', '#d9822b']],
    'Databricks ETL': [['Orders ETL · job 481', 'D', '#d9483b'], ['Unity Catalog · orders', 'D', '#d9483b']],
    'Platform API': [['GET /v2/orders · spec', 'S', '#3f9e52'], ['PLAT-88 · Rate limiter', 'J', '#2684ff']],
    'Design review': [['Checkout redesign · Figma', 'F', '#a259ff']],
  };
  const LINKS = {
    'Kafka migration': ['KIP-848 · Consumer rebalance protocol', 'K', '#3a3b42'],
    'AWS infra': ['MSK pricing · AWS', 'A', '#d9822b'],
    'Databricks ETL': ['Delta Lake · MERGE INTO docs', 'D', '#d9483b'],
    'Platform API': ['RFC 9110 · HTTP semantics', 'R', '#5d5e66'],
    'Design review': ['Checkout · prototype', 'F', '#a259ff'],
    'Inbox': ['Show HN thread', 'Y', '#ff6600'],
  };
  const projNames = Object.keys(RAIL);
  let active = 'Kafka migration', newTabs = 0;
  function renderRail() {
    $('#working').style.setProperty('--c', P[active]);
    $('#working').innerHTML = `<span class="sw" style="width:8px;height:8px;border-radius:3px;background:${P[active]}"></span>Working in <b>${esc(active)}</b>`;
    $('#proj-list').innerHTML = projNames.map(n => {
      const tabs = RAIL[n], on = n === active;
      const shown = tabs.slice(-5);
      const sub = on ? `<div class="proj-tabs">${tabs.length > 5 ? `<div class="proj-tab">+${tabs.length - 5} more</div>` : ''}${shown.map(([t, l, c]) => `<div class="proj-tab">${fav(l, c)}${esc(t)}</div>`).join('')}</div>` : '';
      return `<button type="button" class="proj" style="--c:${P[n]}" data-p="${esc(n)}" aria-pressed="${on}"><span class="sw"></span>${esc(n)}<span class="n">${tabs.length}</span></button>${sub}`;
    }).join('');
    const tabs = RAIL[active];
    $('#page-tabs').innerHTML = tabs.slice(-6).map(([t, l, c]) => `<span class="page-tab">${fav(l, c)}<span>${esc(t)}</span></span>`).join('');
    $('#page-hint').textContent = `New tabs land in ${active}.`;
  }
  function nextProject() { active = projNames[(projNames.indexOf(active) + 1) % projNames.length]; renderRail(); }
  $('#proj-list').addEventListener('click', e => { const b = e.target.closest('.proj'); if (b) { active = b.dataset.p; renderRail(); } });
  $('#new-tab').addEventListener('click', () => { RAIL[active].push([`New Tab ${++newTabs}`, '+', '#5d5e66']); renderRail(); toast(`New tab added to ${active}.`); });
  $('#follow-link').addEventListener('click', () => {
    const [t, l, c] = LINKS[active], opener = RAIL[active][RAIL[active].length - 1];
    RAIL[active].push([t, l, c]); renderRail();
    toast(`Opened from "${opener[0]}". It joined ${active}.`);
  });
  $$('[data-theme]').forEach(b => b.addEventListener('click', () => {
    $('#rail').classList.toggle('light', b.dataset.theme === 'light');
    $$('[data-theme]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  }));
  renderRail();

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
  // Same page if it differs only by #anchor or a trailing slash
  const norm = u => u.replace(/#.*$/, '').replace(/\/$/, '');
  let dash, group = 'domain', merged = 0;
  const resetDash = () => { dash = INBOX.map(([t, u, k, l, c], id) => ({ id, t, u, k, l, c, sel: false })); merged = 0; };
  function dups() {
    const seen = new Set(), d = new Set();
    for (const r of dash) { const n = norm(r.u); if (seen.has(n)) d.add(r.id); else seen.add(n); }
    return d;
  }
  function renderDash() {
    const d = dups(), sel = dash.filter(r => r.sel).length;
    const key = r => group === 'domain' ? r.u.split('/')[0] : group === 'kind' ? r.k : '';
    const groups = new Map();
    for (const r of dash) { const k = key(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    let html = '';
    for (const [k, items] of groups) {
      if (k) html += `<div class="dash-group">${esc(k)} <span>${items.length}</span></div>`;
      for (const r of items) html += `<label class="dash-row${r.sel ? ' sel' : ''}" data-id="${r.id}"><input type="checkbox"${r.sel ? ' checked' : ''} aria-label="Select ${esc(r.t)}">${fav(r.l, r.c)}<div class="row-main"><div class="row-t">${esc(r.t)}</div><div class="row-u">${esc(r.u)}</div></div>${d.has(r.id) ? '<span class="chip dup">duplicate</span>' : ''}<span class="chip">${esc(r.k)}</span></label>`;
    }
    $('#dash-list').innerHTML = html || '<div class="spot-empty">Inbox zero. Nice.</div>';
    $('#dash-sub').textContent = `${dash.length} unfiled tabs`;
    $('#dash-status').innerHTML = `<span style="color:var(--green)">●</span> Local · ${d.size} duplicate${d.size === 1 ? '' : 's'}${merged ? ` · ${merged} merged` : ''}${sel ? ` · ${sel} selected` : ''}`;
    $('#dash-merge').disabled = !d.size;
    $('#dash-close').disabled = !sel;
    $('#dash-close').textContent = sel ? `Close ${sel} selected` : 'Close selected';
    $('#dash-reset').hidden = dash.length === INBOX.length;
    $$('[data-group]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.group === group)));
  }
  function removeRows(ids, after) {
    ids.forEach(id => { const el = $(`.dash-row[data-id="${id}"]`); if (el) el.classList.add('leaving'); });
    setTimeout(() => { dash = dash.filter(r => !ids.has(r.id)); after(); renderDash(); }, reduced ? 0 : 320);
  }
  function dashMerge() {
    const d = dups();
    if (!d.size) { toast('No duplicates left to merge.'); return; }
    removeRows(d, () => { merged += d.size; toast(`Merged ${d.size} duplicate tab${d.size === 1 ? '' : 's'}.`); });
  }
  $('#dash-list').addEventListener('change', e => {
    const row = e.target.closest('.dash-row'); if (!row) return;
    const r = dash.find(x => x.id === +row.dataset.id); r.sel = e.target.checked; renderDash();
  });
  $('#dash-merge').addEventListener('click', dashMerge);
  $('#dash-close').addEventListener('click', () => {
    const ids = new Set(dash.filter(r => r.sel).map(r => r.id));
    removeRows(ids, () => toast(`Closed ${ids.size} tab${ids.size === 1 ? '' : 's'}.`));
  });
  $('#dash-reset').addEventListener('click', () => { resetDash(); renderDash(); });
  $$('[data-group]').forEach(b => b.addEventListener('click', () => { group = b.dataset.group; renderDash(); }));
  resetDash(); renderDash();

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
      ? `${sensitiveCount} sensitive tabs hidden from Spotlight, the sidebar, and the dashboard.`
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
      $$('[data-count]', e.target).forEach(countUp);
      io.unobserve(e.target);
    }), { threshold: 0.15 });
    $$('.reveal').forEach(el => io.observe(el));
  } else {
    $$('.reveal').forEach(el => el.classList.add('in'));
  }
})();
