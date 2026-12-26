// bench.js — performance benchmark for background.js, runnable with plain Node.
//
//   node tests/perf/bench.js            # full sweep, fails build if a budget is breached
//   node tests/perf/bench.js --quick    # fewer sizes / iterations
//   node tests/perf/bench.js --json      # machine-readable output, never fails
//   node tests/perf/bench.js --no-budget # report only, never fails
//
// What it measures, per tab-count, by driving the REAL background.js message
// API through the same in-memory Chrome mock the functional tests use:
//   - getState          (read + live-notification refresh + state serialize)
//   - getDuplicateCount  (O(n) URL grouping)
//   - mergeDuplicates    (O(n) group + delete + persist)   [mutating: fresh boot/run]
//   - assignTabs         (bulk reassign every tab)          [mutating: fresh boot/run]
//   - onCreated          (per-event routing of a new tab)   [mutating: fresh boot/run]
//   - startupSync        (onStartup → syncLiveTabs, new tab ids)  [mutating: fresh boot/run]
//   - storage footprint  (bytes of persisted state — quota signal)
//   - heap delta         (process RSS growth holding state)
//
// Zero dependencies. Honors the project's "no build tooling / test-runner only"
// constraint: this is just a Node script.

import { performance } from 'node:perf_hooks';
import { boot, send, fire } from '../chrome-mock.js';
import { genState, storageBytes } from './bench-state.js';

// Spotlight's per-keystroke ranking is pure (rank.js); importing it populates
// globalThis.TabosaurusRank, which we can time directly against large state.
await import('../../spotlight/rank.js');
const Rank = globalThis.TabosaurusRank;

const argv = new Set(process.argv.slice(2));
const QUICK = argv.has('--quick');
const JSON_OUT = argv.has('--json');
const NO_BUDGET = argv.has('--no-budget') || JSON_OUT;

const SIZES = QUICK ? [200, 1000, 3000] : [200, 1000, 2500, 5000, 10000];

// Iteration counts: read-only ops are cheap to repeat; mutating ops re-boot the
// whole background per sample, so we take fewer.
const READ_ITERS = QUICK ? 9 : 25;
const MUT_ITERS = QUICK ? 5 : 9;
const WARMUP = 3;

// Budgets are evaluated at the LARGEST size only. They are deliberately loose —
// the point is to catch accidental O(n^2) blowups and quota risk on a dev
// machine, not to police absolute milliseconds. Tune to your hardware. The
// scaling guard below is the stricter, hardware-independent check.
const BUDGETS = {
  getState_ms: 400,
  getDuplicateCount_ms: 120,
  mergeDuplicates_ms: 600,
  assignTabs_ms: 300,
  onCreated_ms: 60,
  startupSync_ms: 1500,
  spotlightQuery_ms: 60,   // per-keystroke ranking must feel instant
  storage_mb: 30,
  // Max allowed SIZE-NORMALIZED growth (timeRatio / tabCountRatio) between the
  // two largest sizes. 1.0 = perfectly linear; quadratic trends toward the size
  // ratio itself (e.g. 3.0 for a ×3 step). 1.8 passes linear-with-noise and
  // trips genuine super-linear regressions. Hardware-independent tripwire.
  maxScalingNorm: 1.8,
};

// ── timing helpers ──────────────────────────────────────────────────────────

function stats(samples) {
  const s = [...samples].sort((a, b) => a - b);
  const at = (p) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
  return { median: at(0.5), p95: at(0.95), min: s[0], max: s[s.length - 1] };
}

/** Time a synchronous-ish async op repeated against ONE booted mock. */
async function timeOnShared(mock, fn, iters) {
  for (let i = 0; i < WARMUP; i++) await fn(mock);
  const samples = [];
  for (let i = 0; i < iters; i++) {
    const t0 = performance.now();
    await fn(mock);
    samples.push(performance.now() - t0);
  }
  return stats(samples);
}

/** Time a MUTATING op: fresh boot per sample so each run sees pristine state. */
async function timeFreshBoot(makeFixture, fn, iters) {
  const samples = [];
  for (let i = 0; i < iters + WARMUP; i++) {
    const { fixture, liveTabs } = makeFixture();
    const mock = await boot({ fixture, liveTabs });
    const t0 = performance.now();
    await fn(mock, fixture);
    const dt = performance.now() - t0;
    if (i >= WARMUP) samples.push(dt);
  }
  return stats(samples);
}

// ── the sweep ────────────────────────────────────────────────────────────────

async function runSize(tabs) {
  const makeFixture = () => genState({ tabs, projects: 12, liveFraction: 0.4, dupFraction: 0.25 });
  const { fixture, liveTabs } = makeFixture();

  // Read-only ops share one boot.
  const sharedMock = await boot({ fixture, liveTabs });

  const getState = await timeOnShared(
    sharedMock, (m) => send(m, { type: 'getState' }), READ_ITERS);

  const getDup = await timeOnShared(
    sharedMock, (m) => send(m, { type: 'getDuplicateCount' }), READ_ITERS);

  // Spotlight ranking is pure and runs on every keystroke. Time a non-empty
  // query ('path/1' hits many synthetic URLs) — the worst case that scans every
  // non-pinned tab and builds a haystack per tab.
  const spotlightQuery = await timeOnShared(
    sharedMock, () => { Rank.getTabResults(fixture, 'path/1'); }, READ_ITERS);

  // Mutating ops: fresh boot each sample.
  const allIds = Object.keys(fixture.tabs);
  const merge = await timeFreshBoot(
    makeFixture, (m) => send(m, { type: 'mergeDuplicates' }), MUT_ITERS);

  const assign = await timeFreshBoot(
    makeFixture, (m) => send(m, { type: 'assignTabs', tabEntryIds: allIds, toProjectId: 'p0' }), MUT_ITERS);

  // onCreated: simulate Chrome opening one brand-new tab into a large state.
  const onCreated = await timeFreshBoot(
    makeFixture,
    async (m) => {
      const newId = 99999;
      m.addOpenTab({ id: newId, windowId: 1, url: 'https://new.example.com/x', title: 'New' });
      for (const cb of m.listeners.tabsOnCreated) {
        await cb({ id: newId, windowId: 1, url: 'https://new.example.com/x', title: 'New' });
      }
    },
    MUT_ITERS);

  // Startup sync after a browser restart: Chrome hands out new tab ids, so
  // every open tab goes through the reuse-by-URL path.
  const startupSync = await timeFreshBoot(
    () => {
      const g = genState({ tabs, projects: 12, liveFraction: 0.4, dupFraction: 0.25 });
      g.liveTabs = g.liveTabs.map(t => ({ ...t, id: t.id + 100000 }));
      return g;
    },
    (m) => fire(m, 'onStartup'),
    MUT_ITERS);

  // Footprint + memory.
  const bytes = storageBytes(fixture);
  global.gc?.();
  const rssBefore = process.memoryUsage().rss;
  const heldMock = await boot({ fixture, liveTabs });
  await send(heldMock, { type: 'getState' });
  const rssAfter = process.memoryUsage().rss;

  return {
    tabs,
    live: liveTabs.length,
    getState,
    getDuplicateCount: getDup,
    spotlightQuery,
    mergeDuplicates: merge,
    assignTabs: assign,
    onCreated,
    startupSync,
    storageBytes: bytes,
    rssDeltaBytes: Math.max(0, rssAfter - rssBefore),
  };
}

// ── reporting ────────────────────────────────────────────────────────────────

const ms = (n) => `${n.toFixed(1)}ms`;
const mb = (n) => `${(n / 1048576).toFixed(2)}MB`;

function printTable(rows) {
  const cols = [
    ['tabs', (r) => String(r.tabs)],
    ['live', (r) => String(r.live)],
    ['getState p50/p95', (r) => `${ms(r.getState.median)}/${ms(r.getState.p95)}`],
    ['getDup p50', (r) => ms(r.getDuplicateCount.median)],
    ['spotlight p50/p95', (r) => `${ms(r.spotlightQuery.median)}/${ms(r.spotlightQuery.p95)}`],
    ['merge p50', (r) => ms(r.mergeDuplicates.median)],
    ['assign p50', (r) => ms(r.assignTabs.median)],
    ['onCreated p50', (r) => ms(r.onCreated.median)],
    ['startup p50', (r) => ms(r.startupSync.median)],
    ['storage', (r) => mb(r.storageBytes)],
    ['rssΔ', (r) => mb(r.rssDeltaBytes)],
  ];
  const header = cols.map(([h]) => h);
  const body = rows.map((r) => cols.map(([, f]) => f(r)));
  const widths = header.map((h, i) => Math.max(h.length, ...body.map((b) => b[i].length)));
  const fmt = (cells) => cells.map((c, i) => c.padStart(widths[i])).join('  ');
  console.log('\n' + fmt(header));
  console.log(widths.map((w) => '─'.repeat(w)).join('  '));
  for (const b of body) console.log(fmt(b));
}

/** Per-op growth multiplier between the two largest sizes, normalized by the
 *  tab-count ratio. ~1.0 = linear; >1 = super-linear (bad). */
function scalingReport(rows) {
  if (rows.length < 2) return [];
  const a = rows[rows.length - 2];
  const b = rows[rows.length - 1];
  const ratio = b.tabs / a.tabs;
  const ops = ['getState', 'getDuplicateCount', 'spotlightQuery', 'mergeDuplicates', 'assignTabs', 'startupSync'];
  return ops.map((op) => {
    const grow = (b[op].median || 1e-6) / (a[op].median || 1e-6);
    return { op, from: a.tabs, to: b.tabs, sizeRatio: ratio, timeRatio: grow, normalized: grow / ratio };
  });
}

function checkBudgets(rows, scaling) {
  const last = rows[rows.length - 1];
  const fails = [];
  const chk = (name, val, max, unit) => {
    if (val > max) fails.push(`${name} = ${unit === 'mb' ? mb(val) : ms(val)} > budget ${unit === 'mb' ? max + 'MB' : max + 'ms'} @ ${last.tabs} tabs`);
  };
  chk('getState p95', last.getState.p95, BUDGETS.getState_ms, 'ms');
  chk('getDuplicateCount p95', last.getDuplicateCount.p95, BUDGETS.getDuplicateCount_ms, 'ms');
  chk('spotlightQuery p95', last.spotlightQuery.p95, BUDGETS.spotlightQuery_ms, 'ms');
  chk('mergeDuplicates p95', last.mergeDuplicates.p95, BUDGETS.mergeDuplicates_ms, 'ms');
  chk('assignTabs p95', last.assignTabs.p95, BUDGETS.assignTabs_ms, 'ms');
  chk('onCreated p95', last.onCreated.p95, BUDGETS.onCreated_ms, 'ms');
  chk('startupSync p95', last.startupSync.p95, BUDGETS.startupSync_ms, 'ms');
chk('storage', last.storageBytes, BUDGETS.storage_mb * 1048576, 'mb');
  for (const s of scaling) {
    if (s.normalized > BUDGETS.maxScalingNorm) {
      fails.push(`${s.op} scaled ${s.timeRatio.toFixed(2)}x when tabs went ${s.from}→${s.to} (×${s.sizeRatio}); size-normalized ${s.normalized.toFixed(2)} > budget ${BUDGETS.maxScalingNorm} — possible super-linear regression`);
    }
  }
  return fails;
}

// ── main ───────────────────────────────────────────────────────────────────

async function main() {
  const rows = [];
  for (const size of SIZES) {
    rows.push(await runSize(size));
  }
  const scaling = scalingReport(rows);

  if (JSON_OUT) {
    console.log(JSON.stringify({ rows, scaling, budgets: BUDGETS }, null, 2));
    return;
  }

  printTable(rows);

  console.log('\nScaling (largest two sizes, normalized 1.0 = linear):');
  for (const s of scaling) {
    const flag = s.normalized > BUDGETS.maxScalingNorm ? '  ⚠ super-linear' : '';
    console.log(`  ${s.op.padEnd(18)} ${s.timeRatio.toFixed(2)}x for ×${s.sizeRatio} tabs  (norm ${s.normalized.toFixed(2)})${flag}`);
  }

  const fails = checkBudgets(rows, scaling);
  console.log('');
  if (fails.length === 0) {
    console.log('✓ All performance budgets met.');
  } else {
    console.log('✗ Performance budget breaches:');
    for (const f of fails) console.log(`  - ${f}`);
    if (!NO_BUDGET) process.exitCode = 1;
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
