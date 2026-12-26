// security.test.js — hardening: color/URL validation, import normalization, sender allowlist.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

const EVIL_COLOR = 'red"><img src=x onerror=alert(1)>';
const envelope = (s) => ({ format: 'tabosaurus-export', version: '0.2.0', exportedAt: 'now', state: s });
const HEX = /^#[0-9a-f]{3,8}$/i;
const PALETTE_CF = ['#ec7d90', '#e6a85e', '#6fb6ee', '#5ed0a4', '#b094f8', '#c9cace', '#c4a0f5', '#f4a36a'];

test('createProject / recolorProject reject a malicious color', async () => {
  const mock = await boot({ fixture: state({ projects: [{ id: 'p1', name: 'W' }] }) });
  const c = await send(mock, { type: 'createProject', name: 'X', color: EVIL_COLOR });
  assert.ok(HEX.test((await getState(mock)).projects[c.projectId].color), 'falls back to a palette color');
  const r = await send(mock, { type: 'recolorProject', projectId: 'p1', color: EVIL_COLOR });
  assert.deepEqual(r, { ok: false, error: 'Invalid color' });
  assert.equal((await getState(mock)).projects.p1.color, '#4aa3e8');
  assert.equal((await send(mock, { type: 'recolorProject', projectId: 'p1', color: '#abc' })).ok, true);
});

const badBackup = () => state({
  projects: [{ id: 'p1', name: 'W', color: EVIL_COLOR }],
  tabs: [entry({ id: 't1', projectId: 'p1', unreadCount: '<b>', audible: 'yes', cb: '"><script>', cf: 'x' })],
  settings: { keepThreshold: 999, spotlightResultLimit: 9999 },
  stats: { totalMerged: '<i>x</i>', mergeEvents: [{ at: 1, count: 2 }, { at: 'a', count: 1 }, null, { at: 3, count: '<b>' }] },
});

function assertNormalized(s) {
  for (const p of Object.values(s.projects)) assert.ok(HEX.test(p.color), `color ${p.color}`);
  assert.equal(s.settings.keepThreshold, 20);
  assert.equal(s.settings.spotlightResultLimit, 50);
  assert.equal(s.stats.totalMerged, 0);
  assert.deepEqual(s.stats.mergeEvents, [{ at: 1, count: 2 }]);
  const t = Object.values(s.tabs).find(x => x.url === 'https://example.com/');
  assert.equal(t.unreadCount, 0);
  assert.equal(t.audible, false);
  assert.ok(PALETTE_CF.includes(t.cf) && /^rgba\(/.test(t.cb), 'cb/cf from palette');
}

test('importData replace normalizes colors, stats, settings and tab fields', async () => {
  const mock = await boot({ fixture: state({}) });
  await send(mock, { type: 'importData', mode: 'replace', payload: envelope(badBackup()) });
  assertNormalized(await getState(mock));
});

test('importData merge normalizes colors, stats, settings and tab fields', async () => {
  const mock = await boot({ fixture: state({}) });
  await send(mock, { type: 'importData', mode: 'merge', payload: envelope(badBackup()) });
  const s = await getState(mock);
  assert.ok(HEX.test(s.projects.p1.color));
  const t = Object.values(s.tabs)[0];
  assert.equal(t.unreadCount, 0);
  assert.equal(t.audible, false);
  assert.ok(PALETTE_CF.includes(t.cf));
});

test('loadState fixes a stored bad project color and bad settings', async () => {
  const fix = state({ projects: [{ id: 'p1', name: 'W', color: EVIL_COLOR }], settings: { keepThreshold: 999 } });
  fix.projects.inbox.color = 'javascript:1';
  const s = await getState(await boot({ fixture: fix }));
  assert.ok(HEX.test(s.projects.p1.color));
  assert.equal(s.projects.inbox.color, '#8b8d98');
  assert.equal(s.settings.keepThreshold, 20);
});

test('content-script sender is limited to openSpotlight and getTabMarker', async () => {
  const mock = await boot({ fixture: state({}), liveTabs: [{ id: 1, windowId: 1, url: 'https://a.example/' }] });
  const cs = { id: 'test', url: 'https://evil.example/', tab: { id: 1 } };
  for (const type of ['getState', 'exportData', 'importData', 'updateSettings', 'deleteHistory', 'setShareMode']) {
    assert.deepEqual(await send(mock, { type }, cs), { ok: false, error: 'forbidden' }, type);
  }
  assert.equal((await send(mock, { type: 'getTabMarker' }, cs)).ok, true);
  assert.equal((await send(mock, { type: 'openSpotlight' }, cs)).ok, true);
  // The Spotlight frame may be served under a use_dynamic_url id, not the extension id.
  const frame = { id: 'test', url: 'chrome-extension://3f2a9c1e-dynamic/spotlight/frame.html', tab: { id: 1 } };
  assert.equal((await send(mock, { type: 'getState' }, frame)).ok, true);
});

test('toggleSensitiveSite falls back to sender.tab.url', async () => {
  const mock = await boot({ fixture: state({}) });
  const r = await send(mock, { type: 'toggleSensitiveSite' },
    { id: 'test', url: 'chrome-extension://test-id/spotlight/frame.html', tab: { id: 1, url: 'https://bank.example/x' } });
  assert.equal(r.ok, true);
  assert.equal(r.pattern, 'bank.example');
});

test('openUrl / focusTab / restoreProject / openSideBySide refuse unsafe schemes but allow https', async () => {
  const bad = ['javascript:alert(1)', 'data:text/html,<b>x</b>'];
  const mock = await boot({
    fixture: state({
      projects: [{ id: 'p1', name: 'W' }],
      tabs: [
        entry({ id: 'tj', projectId: 'p1', url: bad[0] }),
        entry({ id: 'td', projectId: 'p1', url: bad[1] }),
        entry({ id: 'th', projectId: 'p1', url: 'https://ok.example/' }),
      ],
    }),
  });
  for (const u of bad) assert.deepEqual(await send(mock, { type: 'openUrl', url: u }), { ok: false, error: 'Blocked URL' });
  assert.equal((await send(mock, { type: 'openUrl', url: 'https://ok.example/' })).ok, true);
  assert.deepEqual(mock.calls.tabsCreate.map(t => t.url), ['https://ok.example/']);

  assert.equal((await send(mock, { type: 'focusTab', tabEntryId: 'tj' })).error, 'Blocked URL');
  assert.equal(mock.calls.tabsCreate.length, 1);
  assert.equal((await send(mock, { type: 'focusTab', tabEntryId: 'th' })).action, 'opened');

  await send(mock, { type: 'updateSettings', settings: { lazyRestore: false } });
  await send(mock, { type: 'closeTab', tabEntryId: 'th' });
  await send(mock, { type: 'restoreProject', projectId: 'p1' });
  const urls = mock.calls.windowsCreate.flatMap(w => w.url);
  assert.deepEqual(urls, ['https://ok.example/']);

  await send(mock, { type: 'openSideBySide', tabEntryIds: ['tj', 'td', 'th'] });
  assert.equal(mock.calls.windowsCreate.length, 1, 'only one openable tab: refused');
});
