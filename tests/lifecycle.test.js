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
