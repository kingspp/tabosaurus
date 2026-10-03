// spotlight-injection.test.js — the injected overlay (overlay.js) relies on
// TabosaurusRank being defined, so openSpotlight must inject rank.js FIRST.
// This guards that ordering so a future edit can't break the live overlay.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

test('open-spotlight injects rank.js before overlay.js into the active tab', async () => {
  const mock = await boot({
    fixture: state({ tabs: [entry({ id: 't1' })] }),
    liveTabs: [{ id: 1, windowId: 1, url: 'https://example.com/' }],
  });

  // Fire the keyboard command the way Chrome would.
  assert.ok(mock.listeners.command.length, 'a command listener is registered');
  await mock.listeners.command[0]('open-spotlight');

  assert.equal(mock.calls.executeScript.length, 1, 'injected exactly once');
  assert.deepEqual(
    mock.calls.executeScript[0].files,
    ['spotlight/rank.js', 'spotlight/overlay.js'],
    'rank.js must be injected before overlay.js',
  );
});

test('open-spotlight falls back to popup tab on a restricted page (no inject)', async () => {
  const mock = await boot({
    fixture: state({ tabs: [entry({ id: 't1' })] }),
    liveTabs: [{ id: 1, windowId: 1, url: 'chrome://extensions/' }],
  });

  await mock.listeners.command[0]('open-spotlight');

  assert.equal(mock.calls.executeScript.length, 0, 'no content-script injection on restricted page');
  assert.ok(
    mock.calls.tabsCreate.some(t => String(t.url).includes('spotlight/spotlight.html')),
    'opens the spotlight.html popup fallback instead',
  );
});
