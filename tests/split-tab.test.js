import test   from 'node:test';
import assert from 'node:assert/strict';
import { boot, send } from './chrome-mock.js';
import { state }      from './fixtures.js';

// chrome-mock's windows.get returns { left: 0, top: 0, width: 1280, height: 800 }
// so screenW = 0 + 1280 = 1280, half = 640.

test('splitCurrentTab snaps sender window left and opens same URL on the right', async () => {
  const mock = await boot({ fixture: state({}) });

  const senderTab = { id: 5, windowId: 10, url: 'https://example.com/page' };
  const resp = await send(
    mock,
    { type: 'splitCurrentTab' },
    { id: 'test', url: 'chrome-extension://test-id/spotlight/frame.html', tab: senderTab },
  );

  assert.ok(resp.ok, 'handler should respond ok');

  // Sender window was resized to the left half
  const updates = mock.calls.windowsUpdate;
  assert.equal(updates.length, 1, 'exactly one window update');
  assert.equal(updates[0].id, 10);
  assert.deepEqual(updates[0].props, { left: 0, top: 0, width: 640, height: 800 });

  // A new window was opened with the same URL on the right half
  const creates = mock.calls.windowsCreate;
  assert.equal(creates.length, 1, 'exactly one window created');
  assert.equal(creates[0].url,   'https://example.com/page');
  assert.equal(creates[0].left,  640);
  assert.equal(creates[0].top,   0);
  assert.equal(creates[0].width, 640);
  assert.equal(creates[0].height, 800);
});

test('splitCurrentTab fails gracefully when sender has no tab', async () => {
  const mock = await boot({ fixture: state({}) });
  const resp = await send(mock, { type: 'splitCurrentTab' }, { id: 'test' });
  assert.equal(resp.ok, false);
  assert.ok(resp.error, 'should include an error message');
  assert.equal(mock.calls.windowsUpdate.length, 0, 'no window changes');
  assert.equal(mock.calls.windowsCreate.length, 0, 'no windows created');
});
