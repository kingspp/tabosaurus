// notifications.test.js — the "needs attention" signal that powers the spotlight
// Needs-attention section. A live tab is flagged when its title carries an unread
// badge ("(3)", "• …") or it is playing audio. The signal is derived state on the
// tab entry (unreadCount / audible) and MUST be cleared once the tab is no longer
// live. Guards parseUnreadCount / refreshNotification / clearNotification in
// background.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState, fire } from './chrome-mock.js';

const liveEntry = s => Object.values(s.tabs)[0];

test('flagNotificationTabs defaults on', async () => {
  const mock = await boot();
  const s = await getState(mock);
  assert.equal(s.settings.flagNotificationTabs, true);
});

test('a numeric unread badge in the title sets unreadCount', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://mail.com/', title: 'Inbox' });
  await fire(mock, 'onUpdated', 1, { status: 'complete' },
    { id: 1, windowId: 1, url: 'https://mail.com/', title: 'Inbox (3) — Gmail' });
  const e = liveEntry(await getState(mock));
  assert.equal(e.unreadCount, 3);
});

test('a bullet/dot prefix counts as one unread', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://slack.com/', title: 'Slack' });
  await fire(mock, 'onUpdated', 1, { status: 'complete' },
    { id: 1, windowId: 1, url: 'https://slack.com/', title: '• general | Slack' });
  const e = liveEntry(await getState(mock));
  assert.equal(e.unreadCount, 1);
});

test('a bracketed number mid-title (e.g. Jira sprint "ABC [83]") is NOT an unread count', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://jira.example.com/', title: 'Board' });
  await fire(mock, 'onUpdated', 1, { status: 'complete' },
    { id: 1, windowId: 1, url: 'https://jira.example.com/', title: 'ABC [83] - Agile Board - Jira' });
  const e = liveEntry(await getState(mock));
  assert.equal(e.unreadCount, 0, 'sprint number in [..] is ignored mid-title');
});

test('a bracketed count at the very start of the title (e.g. "[5] Slack") IS an unread count', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://slack.com/', title: 'Slack' });
  await fire(mock, 'onUpdated', 1, { status: 'complete' },
    { id: 1, windowId: 1, url: 'https://slack.com/', title: '[5] general | Slack' });
  const e = liveEntry(await getState(mock));
  assert.equal(e.unreadCount, 5);
});

test('a parenthesized count is trusted anywhere in the title (e.g. "Inbox (728)")', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://mail.com/', title: 'Inbox' });
  await fire(mock, 'onUpdated', 1, { status: 'complete' },
    { id: 1, windowId: 1, url: 'https://mail.com/', title: 'Inbox (728) - prathyush@example.com - Gmail' });
  const e = liveEntry(await getState(mock));
  assert.equal(e.unreadCount, 728);
});

test('a plain title carries no unread count', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://a.com/', title: 'A' });
  await fire(mock, 'onUpdated', 1, { status: 'complete' },
    { id: 1, windowId: 1, url: 'https://a.com/', title: 'Just a normal page (no badge)' });
  const e = liveEntry(await getState(mock));
  assert.equal(e.unreadCount, 0);
});

test('a badge clearing in the title resets unreadCount to 0', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://mail.com/', title: 'Inbox (3)' });
  assert.equal(liveEntry(await getState(mock)).unreadCount, 3, 'set on create');
  await fire(mock, 'onUpdated', 1, { status: 'complete' },
    { id: 1, windowId: 1, url: 'https://mail.com/', title: 'Inbox' });
  assert.equal(liveEntry(await getState(mock)).unreadCount, 0, 'cleared on title change');
});

test('tab.audible flips the entry audible flag', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://meet.com/', title: 'Meet' });
  await fire(mock, 'onUpdated', 1, { audible: true },
    { id: 1, windowId: 1, url: 'https://meet.com/', title: 'Meet', audible: true });
  assert.equal(liveEntry(await getState(mock)).audible, true);

  await fire(mock, 'onUpdated', 1, { audible: false },
    { id: 1, windowId: 1, url: 'https://meet.com/', title: 'Meet', audible: false });
  assert.equal(liveEntry(await getState(mock)).audible, false);
});

test('getState refreshes unreadCount from current Chrome tab title (stale storage scenario)', async () => {
  const mock = await boot();
  // Populate openTabs so chrome.tabs.query() can see the tab, then fire onCreated
  // so background.js tracks it too.
  mock.addOpenTab({ id: 1, windowId: 1, url: 'https://jira.example.com/', title: 'Inbox (83) - Jira' });
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://jira.example.com/', title: 'Inbox (83) - Jira' });
  let e = liveEntry(await getState(mock));
  assert.equal(e.unreadCount, 83, 'starts at 83');

  // Simulate: user reads notifications in Jira, Chrome updates the tab title,
  // but the service worker was asleep / restarted so onUpdated never fired.
  mock.openTabs.get(1).title = 'Inbox (1) - Jira';

  // getState should now query live tabs and return the fresh count.
  e = liveEntry(await getState(mock));
  assert.equal(e.unreadCount, 1, 'refreshed to 1 on getState');
});

test('getState clears notification for a tab whose title no longer has a badge', async () => {
  const mock = await boot();
  mock.addOpenTab({ id: 1, windowId: 1, url: 'https://mail.example.com/', title: 'Inbox (5) - Mail' });
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://mail.example.com/', title: 'Inbox (5) - Mail' });
  assert.equal(liveEntry(await getState(mock)).unreadCount, 5);

  mock.openTabs.get(1).title = 'Inbox - Mail'; // user read everything
  const e = liveEntry(await getState(mock));
  assert.equal(e.unreadCount, 0, 'cleared when badge gone');
});

test('activating (focusing) a flagged tab clears its notification signals', async () => {
  const mock = await boot();
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://mail.com/', title: 'Inbox (5)' });
  let e = liveEntry(await getState(mock));
  assert.equal(e.unreadCount, 5, 'unread set before activation');

  // User clicks the tab — Chrome fires onActivated
  await fire(mock, 'onActivated', { tabId: 1 });
  e = liveEntry(await getState(mock));
  assert.equal(e.unreadCount, 0, 'unread cleared after activation');
  assert.equal(e.audible, false, 'audible cleared after activation');
});

test('closing a flagged tab clears both notification signals', async () => {
  const mock = await boot();
  // File into a real project so the entry survives the close as "saved".
  const { projectId } = await send(mock, { type: 'createProject', name: 'Work' });
  await fire(mock, 'onCreated', { id: 1, windowId: 1, url: 'https://mail.com/', title: 'Inbox' });
  let s = await getState(mock);
  const id = Object.keys(s.tabs)[0];
  await send(mock, { type: 'assignTab', tabEntryId: id, toProjectId: projectId });
  await fire(mock, 'onUpdated', 1, { status: 'complete' },
    { id: 1, windowId: 1, url: 'https://mail.com/', title: 'Inbox (9)', audible: true });
  s = await getState(mock);
  assert.equal(s.tabs[id].unreadCount, 9, 'flagged while live');
  assert.equal(s.tabs[id].audible, true);

  await fire(mock, 'onRemoved', 1);
  s = await getState(mock);
  assert.ok(s.tabs[id], 'saved entry survives');
  assert.equal(s.tabs[id].liveTabId, null);
  assert.equal(s.tabs[id].unreadCount, 0, 'unread cleared on close');
  assert.equal(s.tabs[id].audible, false, 'audible cleared on close');
});
