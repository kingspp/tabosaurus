// perf.test.js — lightweight performance smoke test, runs under `npm test`.
//
// This is NOT the full bench (see bench.js for the sweep + reporting). Its job
// is to fail CI/local test runs if a change makes the hot paths grossly slow or
// super-linear — without being flaky on slow machines. Budgets here are very
// generous; the scaling assertion is the real guard because it's
// hardware-independent (it compares the SAME machine at two sizes).

import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { boot, send, fire } from '../chrome-mock.js';
import { genState } from './bench-state.js';

await import('../../spotlight/rank.js');
const Rank = globalThis.TabosaurusRank;

async function timeOp(mock, msg, iters = 7) {
  for (let i = 0; i < 2; i++) await send(mock, msg);     // warmup
  let best = Infinity;
  for (let i = 0; i < iters; i++) {
    const t0 = performance.now();
    await send(mock, msg);
    best = Math.min(best, performance.now() - t0);        // best-of: least noisy
  }
  return best;
}

test('getState stays well under budget at 2k tabs', async () => {
  const { fixture, liveTabs } = genState({ tabs: 2000 });
  const mock = await boot({ fixture, liveTabs });
  const t = await timeOp(mock, { type: 'getState' });
  // Extremely generous — a healthy linear path is single-digit ms here.
  assert.ok(t < 1500, `getState took ${t.toFixed(1)}ms @2k tabs (budget 1500ms)`);
});

test('getDuplicateCount stays well under budget at 2k tabs', async () => {
  const { fixture, liveTabs } = genState({ tabs: 2000 });
  const mock = await boot({ fixture, liveTabs });
  const t = await timeOp(mock, { type: 'getDuplicateCount' });
  assert.ok(t < 800, `getDuplicateCount took ${t.toFixed(1)}ms @2k tabs (budget 800ms)`);
});

test('spotlight ranking stays well under per-keystroke budget at 2k tabs', async () => {
  const { fixture } = genState({ tabs: 2000 });
  for (let i = 0; i < 2; i++) Rank.getTabResults(fixture, 'path/1');   // warmup
  let best = Infinity;
  for (let i = 0; i < 7; i++) {
    const t0 = performance.now();
    Rank.getTabResults(fixture, 'path/1');
    best = Math.min(best, performance.now() - t0);
  }
  // A keystroke must feel instant; healthy linear path is well under 1ms here.
  assert.ok(best < 250, `spotlight ranking took ${best.toFixed(1)}ms @2k tabs (budget 250ms)`);
});

test('hot read paths scale roughly linearly (not O(n^2))', async () => {
  // Compare the same op at 1k vs 4k tabs on THIS machine. A linear path grows
  // ~4x; we allow up to 8x to absorb GC/JIT noise. Quadratic would be ~16x.
  const smallFix = genState({ tabs: 1000 });
  const largeFix = genState({ tabs: 4000 });
  const small = await boot(smallFix);
  const large = await boot(largeFix);

  const ops = [{ type: 'getState' }, { type: 'getDuplicateCount' }];
  for (const op of ops) {
    const tSmall = await timeOp(small, op);
    const tLarge = await timeOp(large, op);
    const ratio = tLarge / Math.max(tSmall, 0.05);
    assert.ok(
      ratio < 8,
      `${op.type} grew ${ratio.toFixed(1)}x from 1k→4k tabs (×4 size); >8x suggests super-linear scaling`,
    );
  }

  // Spotlight ranking is pure, so time it directly on the fixtures.
  const rankTime = (fixture) => {
    let best = Infinity;
    for (let i = 0; i < 7; i++) {
      const t0 = performance.now();
      Rank.getTabResults(fixture, 'path/1');
      best = Math.min(best, performance.now() - t0);
    }
    return best;
  };
  const rankRatio = rankTime(largeFix.fixture) / Math.max(rankTime(smallFix.fixture), 0.05);
  assert.ok(
    rankRatio < 8,
    `spotlight ranking grew ${rankRatio.toFixed(1)}x from 1k→4k tabs (×4 size); >8x suggests super-linear scaling`,
  );
});

test('startup sync (syncLiveTabs) scales roughly linearly', async () => {
  // Fresh boot per sample: sync mutates state. `newIds` simulates a browser
  // restart, where Chrome hands out tab ids the saved entries have never seen.
  const timeStartup = async (tabs, newIds) => {
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const { fixture, liveTabs } = genState({ tabs });
      const live = newIds ? liveTabs.map(t => ({ ...t, id: t.id + 100000 })) : liveTabs;
      const mock = await boot({ fixture, liveTabs: live });
      const t0 = performance.now();
      await fire(mock, 'onStartup');
      best = Math.min(best, performance.now() - t0);
    }
    return best;
  };
  for (const newIds of [false, true]) {
    const ratio = (await timeStartup(4000, newIds)) / Math.max(await timeStartup(1000, newIds), 0.05);
    assert.ok(
      ratio < 8,
      `onStartup sync (${newIds ? 'new' : 'stable'} tab ids) grew ${ratio.toFixed(1)}x from 1k→4k tabs (×4 size); >8x suggests super-linear scaling`,
    );
  }
});
