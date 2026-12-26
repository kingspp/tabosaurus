import test   from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState } from './chrome-mock.js';
import { state }      from './fixtures.js';

const WEEK_AGO = Date.now() - 8 * 86_400_000;
const earned   = { totalMerged: 30, mergeEvents: [] };
const due = (over = {}) => ({ ...state({ stats: earned }), starPrompt: { since: WEEK_AGO, snoozedUntil: 0, done: false }, ...over });

test('star prompt shows once value is earned after a week', async () => {
  const mock = await boot({ fixture: due() });
  const r = await send(mock, { type: 'getStarPrompt' });
  assert.equal(r.show, true);
  assert.equal(r.merged, 30);
});

test('star prompt stays hidden before a week, or without earned value', async () => {
  let mock = await boot({ fixture: due({ starPrompt: { since: Date.now(), snoozedUntil: 0, done: false } }) });
  assert.equal((await send(mock, { type: 'getStarPrompt' })).show, false);
  mock = await boot({ fixture: due({ stats: { totalMerged: 0, mergeEvents: [] } }) });
  assert.equal((await send(mock, { type: 'getStarPrompt' })).show, false);
});

test('three projects count as earned value', async () => {
  const mock = await boot({ fixture: due({ ...state({ projects: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }] }), starPrompt: { since: WEEK_AGO, snoozedUntil: 0, done: false } }) });
  assert.equal((await send(mock, { type: 'getStarPrompt' })).show, true);
});

test('fresh install starts the clock now', async () => {
  const mock = await boot({});
  assert.ok(Date.now() - (await getState(mock)).starPrompt.since < 5000);
});

test('star or never stops the prompt for good', async () => {
  for (const answer of ['star', 'never']) {
    const mock = await boot({ fixture: due() });
    await send(mock, { type: 'answerStarPrompt', answer });
    assert.equal((await send(mock, { type: 'getStarPrompt' })).show, false);
    assert.equal((await getState(mock)).starPrompt.done, true);
  }
});

test('maybe later snoozes 30 days, a second later stops for good', async () => {
  const mock = await boot({ fixture: due() });
  await send(mock, { type: 'answerStarPrompt', answer: 'later' });
  const sp = (await getState(mock)).starPrompt;
  assert.equal(sp.done, false);
  assert.ok(sp.snoozedUntil - Date.now() > 29 * 86_400_000);
  assert.equal((await send(mock, { type: 'getStarPrompt' })).show, false);
  await send(mock, { type: 'answerStarPrompt', answer: 'later' });
  assert.equal((await getState(mock)).starPrompt.done, true);
});

test('starPrompt setting off hides the prompt', async () => {
  const mock = await boot({ fixture: due() });
  await send(mock, { type: 'updateSettings', settings: { starPrompt: false } });
  assert.equal((await send(mock, { type: 'getStarPrompt' })).show, false);
});

test('a replace import keeps the star prompt answer', async () => {
  const mock = await boot({ fixture: due({ starPrompt: { since: WEEK_AGO, snoozedUntil: 0, done: true } }) });
  await send(mock, { type: 'importData', mode: 'replace', payload: { state: state({ stats: earned }) } });
  assert.equal((await getState(mock)).starPrompt.done, true);
});
