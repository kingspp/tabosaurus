// lifecycle.test.js — tab lifecycle and the history-vs-saved differentiator.
//
// The single most important behavior in Tabosaurus: a closed Inbox tab is only
// KEPT if the user signalled intent (pinned / filed in a project) or keeps
// returning to it (open frequency >= keepThreshold). Otherwise it's discarded
// as transient history so the Inbox doesn't fill with duplicates. If you touch
// recordOpen / isKeepWorthy / onRemoved, these tests are your guardrail.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState, fire } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

test('fresh install creates the Inbox project and no tabs', async () => {
  const mock = await boot();
  const s = await getState(mock);
  assert.ok(s.projects.inbox);
  assert.equal(s.projectOrder[0], 'inbox');
  assert.deepEqual(Object.keys(s.tabs), []);
});

test('onCreated files a new tab into the Inbox and counts one open', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://a.com/x', title: 'A' });
  const s = await getState(mock);
  const e = Object.values(s.tabs);
  assert.equal(e.length, 1);
  assert.equal(e[0].projectId, 'inbox');
  assert.equal(e[0].liveTabId, 1);
  assert.equal(s.urlStats['https://a.com/x'].count, 1);
});

test('organic tab open records firstLoadMs (real Chrome fires onCreated with a blank url, not the real one)', async () => {
  const mock = await boot();
  // Real Chrome: Tab.url is "" at creation time; the target lives in pendingUrl
  // until navigation commits. Our fixtures elsewhere pass the real url directly,
  // which the service worker never actually sees this early.
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: '', pendingUrl: 'https://a.com/x', title: '' });
  await fire(mock, 'onUpdated', 1, { status: 'complete' }, { id: 1, windowId: 1, url: 'https://a.com/x', title: 'A' });
  const s = await getState(mock);
  const e = Object.values(s.tabs);
  assert.equal(e.length, 1);
  assert.ok(e[0].firstLoadMs !== null, 'firstLoadMs recorded for an organically opened tab');
});

test('a URL typed into the New Tab page records firstLoadMs', async () => {
  const mock = await boot();
  // Most tabs start on chrome://newtab (ignored), then navigate — there's no
  // onCreated for a real URL, so the timer has to start on status 'loading'.
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: '', pendingUrl: 'chrome://newtab/', title: '' });
  await fire(mock, 'onUpdated', 1, { status: 'loading', url: 'https://a.com/x' }, { id: 1, windowId: 1, url: 'https://a.com/x', title: '' });
  await fire(mock, 'onUpdated', 1, { status: 'complete' }, { id: 1, windowId: 1, url: 'https://a.com/x', title: 'A' });
  const e = Object.values((await getState(mock)).tabs);
  assert.equal(e.length, 1);
  assert.ok(e[0].firstLoadMs !== null, 'firstLoadMs recorded for a typed-in URL');
});

test('a tracked tab with no first-load timing gets one on its next load', async () => {
  const mock = await boot();
  await fire(mock, 'onUpdated', 1, { status: 'complete' }, { id: 1, windowId: 1, url: 'https://a.com/x', title: 'A' });
  assert.equal(Object.values((await getState(mock)).tabs)[0].firstLoadMs, null, 'discovered mid-load: no timing yet');
  await fire(mock, 'onUpdated', 1, { status: 'loading' }, { id: 1, windowId: 1, url: 'https://a.com/x', title: 'A' });
  await fire(mock, 'onUpdated', 1, { status: 'complete' }, { id: 1, windowId: 1, url: 'https://a.com/x', title: 'A' });
  assert.ok(Object.values((await getState(mock)).tabs)[0].firstLoadMs !== null);
});

test('a one-off tab is discarded on close (frequency below threshold)', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://a.com/x', title: 'A' });
  await fire(mock, 'onRemoved', 1);
  const s = await getState(mock);
  assert.deepEqual(Object.keys(s.tabs), [], 'transient tab pruned');
  // urlStats survives so frequency can still accrue across future visits.
  assert.equal(s.urlStats['https://a.com/x'].count, 1);
});

test('a frequently reopened tab is KEPT once it reaches keepThreshold (3)', async () => {
  const mock = await boot();
  for (let i = 1; i <= 3; i++) {
    await fire(mock, 'onCreated', { id: i, windowId: 1, url: 'https://a.com/x', title: 'A' });
    await fire(mock, 'onRemoved', i);
  }
  const s = await getState(mock);
  const kept = Object.values(s.tabs);
  assert.equal(kept.length, 1, 'one kept entry survives');
  assert.equal(kept[0].liveTabId, null);
  assert.equal(kept[0].kept, true);
  assert.equal(s.urlStats['https://a.com/x'].count, 3);
});

test('a tab filed into a project is kept on close even at frequency 1', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://a.com/x', title: 'A' });
  let s = await getState(mock);
  const id = Object.keys(s.tabs)[0];
  // Deliberate intent: file the tab into a real project.
  const { projectId } = await send(mock, { type: 'createProject', name: 'Work' });
  await send(mock, { type: 'assignTab', tabEntryId: id, toProjectId: projectId });
  await fire(mock, 'onRemoved', 1);
  s = await getState(mock);
  const survivors = Object.values(s.tabs);
  assert.equal(survivors.length, 1, 'project-filed tab survives close');
  assert.equal(survivors[0].projectId, projectId);
  assert.equal(survivors[0].kept, true);
});

test("reopening a saved tab's URL in a new Chrome tab reattaches instead of duplicating", async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://a.com/x', title: 'A' });
  let s = await getState(mock);
  const id = Object.keys(s.tabs)[0];
  const { projectId } = await send(mock, { type: 'createProject', name: 'Work' });
  await send(mock, { type: 'assignTab', tabEntryId: id, toProjectId: projectId });
  await fire(mock, 'onRemoved', 1);

  // User opens the same URL in a brand-new Chrome tab (different tab id) —
  // not through Tabosaurus's own focus-existing-tab flow.
  await fire(mock, 'onCreated', { id: 2, windowId: 1, url: 'https://a.com/x', title: 'A' });

  s = await getState(mock);
  const entries = Object.values(s.tabs);
  assert.equal(entries.length, 1, 'reopened tab reattaches to the saved entry instead of duplicating');
  assert.equal(entries[0].liveTabId, 2);
  assert.equal(entries[0].projectId, projectId, 'stays filed in its project');
});

test('two tabs opened simultaneously on the same URL collapse into one entry on close, not a duplicate pair', async () => {
  const mock = await boot();
  // All three tabs are live at once, so the create-time reuse-by-url guard
  // (which only matches an already-CLOSED entry) can't fold them together —
  // each gets its own entry.
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://a.com/x', title: 'A' });
  await fire(mock, 'onCreated', { id: 2, windowId: 1, url: 'https://a.com/x', title: 'A' });
  await fire(mock, 'onCreated', { id: 3, windowId: 1, url: 'https://a.com/x', title: 'A' });
  let s = await getState(mock);
  assert.equal(Object.keys(s.tabs).length, 3, 'three separate live entries while all three tabs are open');

  // Frequency (3) clears keepThreshold, so each survives its own close as "kept".
  await fire(mock, 'onRemoved', 1);
  await fire(mock, 'onRemoved', 2);
  await fire(mock, 'onRemoved', 3);

  s = await getState(mock);
  const survivors = Object.values(s.tabs);
  assert.equal(survivors.length, 1, 'closed duplicates for the same URL collapse into a single saved entry');
  assert.equal(survivors[0].liveTabId, null);
  assert.equal(survivors[0].kept, true);
});

test('Google Calendar week-view visits collapse to one entry despite the date changing every week', async () => {
  const mock = await boot();
  const weekUrls = [
    'https://calendar.google.com/calendar/u/0/r/week/2026/9/28',
    'https://calendar.google.com/calendar/u/0/r/week/2026/10/5',
    'https://calendar.google.com/calendar/u/0/r/week/2026/10/12',
  ];
  for (let i = 0; i < weekUrls.length; i++) {
    await fire(mock, 'onCreated', { id: i + 1, windowId: 1, url: weekUrls[i], title: 'Calendar' });
    await fire(mock, 'onRemoved', i + 1);
  }
  const s = await getState(mock);
  const kept = Object.values(s.tabs);
  assert.equal(kept.length, 1, 'weekly visits collapse into one entry instead of one-per-week');
  assert.equal(kept[0].kept, true, 'the collapsed entry reaches keepThreshold like a normal frequent visit');
});

test('navigating an existing tab to a new URL counts a second open', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://a.com/x', title: 'A' });
  await fire(mock, 'onUpdated', 1, { url: 'https://b.com/y' }, { id: 1, windowId: 1, url: 'https://b.com/y', title: 'B' });
  const s = await getState(mock);
  assert.equal(s.urlStats['https://b.com/y'].count, 1);
  const e = Object.values(s.tabs)[0];
  assert.equal(e.url, 'https://b.com/y');
});

// ── Opener-project inheritance (inheritOpenerProject, default on) ──────────

test('new tab inherits the opener tab\'s project when inheritOpenerProject is on', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 10, windowId: 1, url: 'https://opener.com', title: 'Opener' });
  let s = await getState(mock);
  const openerEntryId = Object.keys(s.tabs)[0];
  const { projectId } = await send(mock, { type: 'createProject', name: 'Work' });
  await send(mock, { type: 'assignTab', tabEntryId: openerEntryId, toProjectId: projectId });

  await fire(mock, 'onCreated', { id: 11, windowId: 1, url: 'https://new.com', title: 'New', openerTabId: 10 });
  s = await getState(mock);
  const newEntry = Object.values(s.tabs).find(t => t.liveTabId === 11);
  assert.equal(newEntry.projectId, projectId, "new tab inherits opener's project");
});

test('opener inheritance is skipped when inheritOpenerProject is off (falls back to routing)', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 10, windowId: 1, url: 'https://opener.com', title: 'Opener' });
  let s = await getState(mock);
  const openerEntryId = Object.keys(s.tabs)[0];
  const { projectId: workId } = await send(mock, { type: 'createProject', name: 'Work' });
  await send(mock, { type: 'assignTab', tabEntryId: openerEntryId, toProjectId: workId });
  await send(mock, { type: 'updateSettings', settings: { inheritOpenerProject: false } });

  // routingMode defaults to 'project' with viewedProjectId still 'inbox'.
  await fire(mock, 'onCreated', { id: 11, windowId: 1, url: 'https://new.com', title: 'New', openerTabId: 10 });
  s = await getState(mock);
  const newEntry = Object.values(s.tabs).find(t => t.liveTabId === 11);
  assert.equal(newEntry.projectId, 'inbox', 'falls back to routing instead of inheriting');
});

test('no opener falls back to existing routing', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://a.com', title: 'A' });
  const s = await getState(mock);
  const e = Object.values(s.tabs)[0];
  assert.equal(e.projectId, 'inbox', 'no opener → routing-based default (viewedProjectId=inbox)');
});

test('an opener tab id with no tracked entry falls back to existing routing', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://a.com', title: 'A', openerTabId: 999 });
  const s = await getState(mock);
  const e = Object.values(s.tabs)[0];
  assert.equal(e.projectId, 'inbox', 'untracked opener → routing-based default');
});

// ─── urlStats pruning ─────────────────────────────────────────────────────────

const DAY = 86_400_000;
const OLD = Date.now() - 400 * DAY;
const stat = (count, lastOpenedAt) => ({ count, lastOpenedAt });

test('load prunes a stale below-threshold urlStats key', async () => {
  const mock = await boot({ fixture: state({ urlStats: { 'https://old.com/a': stat(1, OLD) } }) });
  assert.equal((await getState(mock)).urlStats['https://old.com/a'], undefined);
});

test('load keeps a stale urlStats key at or above keepThreshold', async () => {
  const mock = await boot({ fixture: state({ urlStats: { 'https://old.com/a': stat(3, OLD) } }) });
  assert.equal((await getState(mock)).urlStats['https://old.com/a'].count, 3);
});

test('load keeps a recent below-threshold urlStats key', async () => {
  const mock = await boot({ fixture: state({ urlStats: { 'https://new.com/a': stat(1, Date.now() - DAY) } }) });
  assert.equal((await getState(mock)).urlStats['https://new.com/a'].count, 1);
});

test('load keeps a stale below-threshold key whose URL belongs to an existing closed entry', async () => {
  const mock = await boot({ fixture: state({
    tabs: [entry({ id: 's1', url: 'https://saved.com/p/', kept: true })],
    urlStats: { 'https://saved.com/p': stat(1, OLD) },
  }) });
  assert.equal((await getState(mock)).urlStats['https://saved.com/p'].count, 1);
});

test('urlStatsRetentionDays 0 disables pruning', async () => {
  const mock = await boot({ fixture: state({
    settings: { urlStatsRetentionDays: 0 },
    urlStats: { 'https://old.com/a': stat(1, OLD) },
  }) });
  assert.equal((await getState(mock)).urlStats['https://old.com/a'].count, 1);
});

test('pruning keeps the history-vs-saved rule: an old frequent URL is still kept after reopen+close', async () => {
  const mock = await boot({ fixture: state({ urlStats: { 'https://a.com/x': stat(3, OLD) } }) });
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://a.com/x', title: 'A' });
  await fire(mock, 'onRemoved', 1);
  const s = await getState(mock);
  assert.equal(Object.values(s.tabs).length, 1, 'kept, not discarded');
  assert.equal(s.urlStats['https://a.com/x'].count, 4);
});

// ─── commitSave failure handling ──────────────────────────────────────────────

test('a rejected write prunes low-count urlStats regardless of age, then retries and persists', async () => {
  const recent = Date.now() - DAY;
  const mock = await boot({ fixture: state({
    tabs: [entry({ id: 's1', url: 'https://saved.com/p', kept: true })],
    urlStats: {
      'https://low.com/a': stat(1, recent),
      'https://high.com/a': stat(5, recent),
      'https://saved.com/p': stat(1, recent),
    },
  }) });
  mock.failNextSets = 1;
  await send(mock, { type: 'createProject', name: 'Work' });
  const persisted = mock.store.tabosaurusState;
  assert.equal(persisted.urlStats['https://low.com/a'], undefined);
  assert.equal(persisted.urlStats['https://high.com/a'].count, 5);
  assert.equal(persisted.urlStats['https://saved.com/p'].count, 1);
  assert.ok(Object.values(persisted.projects).some(p => p.name === 'Work'), 'the mutation itself persisted');
});

test('two rejected writes do not throw and later messages still work', async () => {
  const mock = await boot();
  mock.failNextSets = 2;
  const origError = console.error; console.error = () => {};
  try { await send(mock, { type: 'createProject', name: 'A' }); } finally { console.error = origError; }
  assert.equal(mock.failNextSets, 0);
  await send(mock, { type: 'createProject', name: 'B' });
  const names = Object.values(mock.store.tabosaurusState.projects).map(p => p.name);
  assert.ok(names.includes('A') && names.includes('B'), 'later write persists everything');
});
