# Tests

Zero-dependency regression tests for `background.js`, run on Node's built-in test runner.

```
cd tabosaurus
npm test                              # run everything
node --test tests/lifecycle.test.js   # run one file
```

Requires Node 18+ (developed on 22). No `npm install` — there are no dependencies.

## Why this exists

`background.js` is a Manifest V3 service worker with **no exports**: it registers `chrome.*` listeners at import time and keeps all state in a module-level variable. We test it **without changing the source** by faking the Chrome API and driving the real handler. A green test therefore reflects the real behavior the extension ships, including side effects (which tabs were closed, which windows created).

## How it works

`chrome-mock.js` provides the harness:

- `installChrome()` builds an in-memory fake of the subset of `chrome.*` that `background.js` uses (storage, tabs, windows, runtime, commands, etc.), installs it on `globalThis.chrome`, and captures every listener `background.js` registers plus every side-effecting call.
- `importBackground()` imports a **fresh copy** of `background.js` per call (cache-busted URL), so module-level state doesn't leak between tests. This only works because `package.json` marks the folder `"type": "module"`.
- `boot({ fixture, liveTabs })` is the usual entry point: install chrome, optionally seed `chrome.storage.local["tabosaurusState"]` with a fixture, import the background, and force `loadState()`. Returns the mock handle.
- `send(mock, msg)` calls the background's `onMessage` handler and resolves with its `sendResponse` value — i.e. `chrome.runtime.sendMessage`.
- `getState(mock)` is `send(mock, { type: 'getState' })` unwrapped.
- `fire(mock, 'onCreated'|'onRemoved'|'onUpdated'|..., ...args)` invokes the captured tab-event listeners the way Chrome would.

`fixtures.js` builds state to seed:

- `entry(overrides)` — one `TabEntry` with sensible defaults. Pass `liveTabId` to mark it open.
- `state({ tabs, projects, settings, urlStats, windowLayouts, migratedHistorySplit, ... })` — a full `tabosaurusState`. `tabs`/`projects` accept arrays; Inbox is added automatically.

## Inspecting side effects

`mock.calls` records outbound Chrome calls so you can assert on them:

```
mock.calls.tabsRemove     // array of id-arrays passed to chrome.tabs.remove
mock.calls.tabsCreate     // tabs opened
mock.calls.tabsUpdate     // [{ id, props }] (focus = { active: true })
mock.calls.windowsCreate  // windows opened (restore / side-by-side)
mock.calls.windowsGet     // window-bounds reads (closeSafely)
mock.calls.storageSet     // key-lists of each storage.local.set call; set `mock.failNextSets = n` to make the next n writes reject
```

`mock.store.tabosaurusState` is the persisted storage backing, but prefer asserting via `getState(mock)` (in-memory truth) to avoid races with the debounced `schedSave` timer.

## Adding a test

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, send, getState } from './chrome-mock.js';
import { entry, state } from './fixtures.js';

test('describe the behavior', async () => {
  const mock = await boot({
    fixture: state({ tabs: [entry({ id: 't1', liveTabId: 5, liveWindowId: 1 })] }),
    liveTabs: [{ id: 5, windowId: 1, url: 'https://a' }], // what Chrome reports as open
  });
  await send(mock, { type: 'closeTab', tabEntryId: 't1' });
  const s = await getState(mock);
  assert.equal(s.tabs.t1.liveTabId, null);
  assert.ok(mock.calls.tabsRemove.flat().includes(5));
});
```

Guidelines: assert both resulting **state** and **side effects**; make sure the test would **fail** if the covered code were broken (don't write vacuous assertions); when fixing a bug, add the failing test first.

## Coverage map

| File | Covers |
|---|---|
| `lifecycle.test.js` | Inbox creation, `onCreated` routing, the keep-vs-discard differentiator, frequency, `onUpdated` re-count. |
| `duplicates.test.js` | `getDuplicateCount` and `mergeDuplicates` (live + saved grouping rules). |
| `projects.test.js` | Project CRUD, reorder, delete-reassigns-to-Inbox, Inbox-can't-be-deleted, `assignTabs`. |
| `tab-actions.test.js` | `focusTab` (live vs reopen), `closeTab`, `bulkCloseTabs`, `removeTabEntries`. |
| `sessions.test.js` | `closeSafely` layout snapshot, `restoreProject` (lazy / layout / no-op). |
| `export-import.test.js` | `exportData` envelope, `importData` replace + merge, live-link detach, invalid-payload rejection, round-trip. |
| `merge-windows.test.js` | `mergeWindows` selection-scoped merge, single-window no-op, empty selection, merge-all fallback. |
| `onupdated-saves.test.js` | `onUpdated` schedules a save only when something persisted changed. |
| `migration-settings.test.js` | `migrateHistorySplit`, `updateSettings`, Inbox load invariant. |

## Not covered (yet)

The DOM-rendering surfaces (`sidebar/`, `dashboard/`, `spotlight/`) are not unit-tested — that would need a DOM environment (jsdom), which is a dependency we've avoided. Verify those manually in Chrome. If UI logic grows complex, factor pure helpers out of the render code and unit-test those.
