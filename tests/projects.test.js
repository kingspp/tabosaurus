// projects.test.js — project CRUD and the Inbox invariants.

import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

test('createProject adds a project and appends it to projectOrder', async () => {
  const mock = await boot();
  const { projectId } = await send(mock, { type: 'createProject', name: '  Kafka  ' });
  const s = await getState(mock);
  assert.ok(s.projects[projectId]);
  assert.equal(s.projects[projectId].name, 'Kafka', 'name is trimmed');
  assert.ok(s.projectOrder.includes(projectId));
  assert.ok(s.projects[projectId].color, 'auto-assigned a color');
});

test('renameProject and recolorProject mutate the project', async () => {
  const mock = await boot();
  const { projectId } = await send(mock, { type: 'createProject', name: 'X' });
  await send(mock, { type: 'renameProject', projectId, name: 'Renamed' });
  await send(mock, { type: 'recolorProject', projectId, color: '#123456' });
  const s = await getState(mock);
  assert.equal(s.projects[projectId].name, 'Renamed');
  assert.equal(s.projects[projectId].color, '#123456');
});

test('deleteProject reassigns its tabs back to the Inbox', async () => {
  const fix = state({
    projects: [{ id: 'p1', name: 'Work' }],
    tabs: [entry({ id: 't1', projectId: 'p1' }), entry({ id: 't2', projectId: 'p1' })],
  });
  const mock = await boot({ fixture: fix });
  await send(mock, { type: 'deleteProject', projectId: 'p1' });
  const s = await getState(mock);
  assert.ok(!s.projects.p1, 'project removed');
  assert.ok(!s.projectOrder.includes('p1'));
  assert.equal(s.tabs.t1.projectId, 'inbox');
  assert.equal(s.tabs.t2.projectId, 'inbox');
});

test('the Inbox can never be deleted', async () => {
  const mock = await boot();
  const r = await send(mock, { type: 'deleteProject', projectId: 'inbox' });
  assert.equal(r.ok, false);
  const s = await getState(mock);
  assert.ok(s.projects.inbox);
});

test('reorderProjects replaces the order array', async () => {
  const mock = await boot();
  const a = (await send(mock, { type: 'createProject', name: 'A' })).projectId;
  const b = (await send(mock, { type: 'createProject', name: 'B' })).projectId;
  await send(mock, { type: 'reorderProjects', order: ['inbox', b, a] });
  const s = await getState(mock);
  assert.deepEqual(s.projectOrder, ['inbox', b, a]);
});

test('assignTabs moves a batch of tabs to a project', async () => {
  const fix = state({
    projects: [{ id: 'p1', name: 'Work' }],
    tabs: [entry({ id: 't1' }), entry({ id: 't2' }), entry({ id: 't3' })],
  });
  const mock = await boot({ fixture: fix });
  await send(mock, { type: 'assignTabs', tabEntryIds: ['t1', 't3'], toProjectId: 'p1' });
  const s = await getState(mock);
  assert.equal(s.tabs.t1.projectId, 'p1');
  assert.equal(s.tabs.t2.projectId, 'inbox', 'untouched');
  assert.equal(s.tabs.t3.projectId, 'p1');
});

test('setViewedProject updates the active project', async () => {
  const mock = await boot();
  const p = (await send(mock, { type: 'createProject', name: 'Work' })).projectId;
  await send(mock, { type: 'setViewedProject', projectId: p });
  assert.equal((await getState(mock)).viewedProjectId, p);
});

test('cycle-project commands advance the active project through projectOrder and wrap', async () => {
  // projectOrder becomes ['inbox','a','b'].
  const fix = state({ projects: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] });
  const mock = await boot({ fixture: fix });
  const cmd = mock.listeners.command[0];

  assert.equal((await getState(mock)).viewedProjectId, 'inbox');
  await cmd('cycle-project-next');
  assert.equal((await getState(mock)).viewedProjectId, 'a');
  await cmd('cycle-project-next');
  assert.equal((await getState(mock)).viewedProjectId, 'b');
  await cmd('cycle-project-next'); // wraps to start
  assert.equal((await getState(mock)).viewedProjectId, 'inbox');
  await cmd('cycle-project-prev'); // wraps back to end
  assert.equal((await getState(mock)).viewedProjectId, 'b');
});

test('cycle-project is a no-op with only the Inbox', async () => {
  const mock = await boot();
  const cmd = mock.listeners.command[0];
  await cmd('cycle-project-next');
  assert.equal((await getState(mock)).viewedProjectId, 'inbox', 'nothing to cycle to');
});
