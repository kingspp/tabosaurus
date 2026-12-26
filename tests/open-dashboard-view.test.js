import test   from 'node:test';
import assert from 'node:assert/strict';
import { boot, send } from './chrome-mock.js';
import { state }      from './fixtures.js';

test('openDashboard with view=stats opens dashboard at #stats', async () => {
  const mock = await boot({ fixture: state({}) });
  await send(mock, { type: 'openDashboard', view: 'stats' });
  assert.equal(mock.calls.tabsCreate.at(-1).url, 'chrome-extension://test-id/dashboard/dashboard.html#stats');
});

test('openDashboard with view=stats re-targets an already open dashboard', async () => {
  const mock = await boot({ fixture: state({}) });
  await send(mock, { type: 'openDashboard' });
  assert.ok(!mock.calls.tabsCreate.at(-1).url.includes('#'));
  await send(mock, { type: 'openDashboard', view: 'stats' });
  const u = mock.calls.tabsUpdate.at(-1);
  assert.equal(u.props.url, 'chrome-extension://test-id/dashboard/dashboard.html#stats');
});
