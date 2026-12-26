# Performance testing

Two layers, both zero-dependency:

1. **Headless bench** (`bench.js` + `bench-state.js`) — drives the real
   `background.js` message API through the in-memory Chrome mock at increasing
   tab counts, times the hot paths, reports a table, and fails on budget
   breaches or super-linear scaling. No Chrome required.
2. **Smoke test** (`perf.test.js`) — runs under `npm test` with very generous
   budgets so an accidental O(n²) regression trips the normal test run without
   being flaky.

A third layer — profiling the **actual loaded extension** in Chrome — can't be
automated; see [Profiling the real extension](#profiling-the-real-extension).

## Run the bench

```
node tests/perf/bench.js              # full sweep (200 … 10k tabs), fails on budget breach
node tests/perf/bench.js --quick      # smaller sweep, fewer iterations
node tests/perf/bench.js --json       # machine-readable, never fails
node tests/perf/bench.js --no-budget  # report only, never fails
node --expose-gc tests/perf/bench.js  # more accurate rss delta (forces GC between sizes)
```

The smoke test runs automatically with `npm test`.

## What it measures

Each op is driven through the same public surface the UIs use, so timings
reflect what ships:

| Op | Why it matters | Mutating? |
|---|---|---|
| `getState` | Every UI open/refresh; also runs `refreshAllLiveNotifications` + serializes full state | no |
| `getDuplicateCount` | Badge/dashboard hint; O(n) URL grouping | no |
| `spotlightQuery` | Spotlight ranking (`spotlight/rank.js` `getTabResults`) — runs on **every keystroke** | no |
| `mergeDuplicates` | Bulk cleanup; group + delete + persist | yes (fresh boot per sample) |
| `assignTabs` | Bulk reassign of every tab | yes |
| `onCreated` | Per-event routing cost when a new tab opens into a large state | yes |
| `startupSync` | `onStartup` → `syncLiveTabs` after a restart (new tab ids → reuse-by-URL path) | yes |
| storage footprint | `JSON.stringify` byte size ≈ `chrome.storage.local` usage; quota signal | — |
| rss delta | Heap held while state is live | — |

The Spotlight ranking measured headlessly is the **pure** part only — filter +
score + sort over `state.tabs`, extracted into `spotlight/rank.js` so it's
testable without a DOM (`tests/spotlight-rank.test.js` guards correctness). Both
Spotlight surfaces share it: the injected overlay (`spotlight/overlay.js`, the
primary path — `rank.js` is injected just before it) and the popup fallback
(`spotlight/spotlight.js`). The *rest* of Spotlight's per-keystroke cost — DOM
re-render and the async history/bookmark fetches — needs a real browser; see
[Spotlight responsiveness](#spotlight-responsiveness).

Synthetic state (`bench-state.js`) spreads N tabs across 12 projects, ~40% live,
~25% duplicate URLs, deterministically (seeded RNG) so runs are comparable. It
reuses the same `entry`/`state` builders as the functional tests, so shapes stay
in lockstep with `createTabEntry()`.

## Budgets

Two kinds, in `BUDGETS` at the top of `bench.js`:

- **Absolute ms/MB** at the largest size — loose, machine-dependent, meant to
  catch quota risk and obvious blowups. Tune to your hardware.
- **Size-normalized scaling** (`maxScalingNorm`) — the real tripwire. It
  compares the two largest sizes *on the same machine*, so it's
  hardware-independent. The metric is `timeRatio / tabCountRatio`: 1.0 = linear,
  and quadratic trends toward the size ratio. If it exceeds `maxScalingNorm`
  (default 1.8) the bench fails — that's a likely worse-than-linear regression.

When you intentionally change a hot path, re-run the bench, eyeball the table,
and adjust the budget with a note in the commit message.

## Profiling the real extension

The bench can't see Chrome's own costs (service-worker wake/serialize, DOM
render in `sidebar/`/`dashboard/`/`spotlight/`, Memory Saver). To profile the
loaded extension:

1. **Seed a large state.** Build a big export envelope and import it via the
   dashboard's import, or paste into the service-worker console:
   `node tests/perf/bench.js --json` shows the shape; or in the SW console run
   `chrome.storage.local.set({ tabosaurusState: <state> })` then reload the
   extension. (`bench-state.js`'s `genState().fixture` is exactly that object.)
2. **Service worker timing.** `chrome://extensions` → Tabosaurus → *Inspect
   views: service worker* → Performance panel → record while you trigger
   `getState`/merge/assign from a UI. Look for long tasks and serialization.
3. **Storage footprint, live.** In the SW console:
   `chrome.storage.local.getBytesInUse('tabosaurusState').then(console.log)`.
   `chrome.storage.local` has a quota (~5–10MB unless `unlimitedStorage`); the
   bench's `storage` column is your early-warning for this.
4. **UI render.** Open the sidebar/dashboard with a large state, record the
   Performance panel, and watch scripting + layout time. These DOM surfaces are
   not unit-tested (no jsdom), so this is the only place to catch render
   regressions.
5. **Memory.** Chrome Task Manager (Shift+Esc) → find the extension's service
   worker and any open UI pages; compare RSS empty vs. large state.
6. **Memory Saver.** Tab suspension is delegated to Chrome (a non-negotiable),
   so verify suspended tabs stay tracked and `onUpdated`/`onRemoved` behave —
   functional concern, but worth a glance under load.

### Spotlight responsiveness

The headless bench covers the pure ranking (`getTabResults`), but a keystroke in
the real overlay also pays for: re-rendering every result section to the DOM
(`updateResults` in `spotlight/spotlight.js`), and the async `searchHistory` /
`searchBookmarks` round-trips to the service worker fired per query. To profile
the felt latency:

1. Seed a large state (see step 1 above) and open Spotlight (`Cmd/Ctrl+Shift+`
   the configured shortcut, or the toolbar action).
2. In the Spotlight page's DevTools (right-click the overlay → Inspect, or open
   `spotlight.html`'s devtools), record the Performance panel while typing a
   multi-character query quickly. Look for: long `updateResults` tasks, layout
   thrash from re-rendering all rows, and how long the history/bookmark rows
   take to settle after the tab rows render.
3. If ranking itself ever shows up hot, the bench will have caught it — so a
   slow keystroke in Chrome but a fast `spotlightQuery` in the bench points at
   the render path or the history/bookmark fetch, not the scoring.
4. Sanity-check that result rendering is capped (tabs slice to 12, history/
   bookmarks to a handful) so DOM node count doesn't grow with total tabs.
