// page-indicator.test.js — the on-page pill reads a tiny payload from
// chrome.storage.session, not the full state blob. Every tab runs the content
// script, so listening to the full state woke every renderer on every tab event.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, fire } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

const tick = (ms = 450) => new Promise(r => setTimeout(r, ms)); // > schedSave debounce

test('indicator payload tracks the active project in session storage', async () => {
  const fix = state({ projects: [{ id: 'p1', name: 'Work', color: '#ff0000' }] });
  const mock = await boot({ fixture: fix });
  await send(mock, { type: 'setViewedProject', projectId: 'p1' });
  await tick();
  assert.deepEqual(mock.session.tabosaurusIndicator,
    { enabled: true, projectId: 'p1', name: 'Work', color: '#ff0000' });
});

test('ordinary tab updates do not rewrite the indicator payload', async () => {
  const fix = state({ tabs: [entry({ id: 't1', liveTabId: 70, liveWindowId: 1 })] });
  const mock = await boot({ fixture: fix, liveTabs: [{ id: 70, windowId: 1, url: 'https://example.com/' }] });
  await tick();
  const before = mock.sessionSets.length;
  assert.ok(before >= 1, 'indicator written once on boot');
  for (let i = 0; i < 5; i++) {
    await fire(mock, 'onUpdated', 70, { title: `t${i}` }, { id: 70, windowId: 1, url: 'https://example.com/', title: `t${i}` });
  }
  await tick();
  assert.ok(mock.store.tabosaurusState, 'full state still saved to local');
  assert.equal(mock.sessionSets.length, before, 'no indicator rewrite for unrelated changes');
});
