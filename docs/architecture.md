# Architecture

The engineering map of Tabosaurus. Product rationale: [`../../tab-manager-design-brief.md`](../../tab-manager-design-brief.md).

## Constraints (these are load-bearing — don't break them)

- **Local-only.** Tab URLs never leave the machine. State lives in `chrome.storage.local`. No account, no server, no cloud sync.
- **Free / no dependencies.** Vanilla JS, no build step, no npm packages at runtime. The only `package.json` exists so Node can run the tests (see [Development](development.md)).
- **Chrome, single profile.** No cross-device sync, no collaboration.
- **Does not implement tab suspension** — defers to Chrome's built-in Memory Saver.
- **Does not use Chrome native tab groups** — the owner doesn't use them.
- **Light & dark themed** via CSS variables; follows the system theme with a manual override.

## Overview

Tabosaurus is a service worker that owns all state, plus three thin UI surfaces that read that state and send it commands. There is no framework and no bundler — each surface is a plain HTML page with its own CSS and JS.

```
                        ┌─────────────────────────────┐
                        │       background.js          │
                        │  (MV3 service worker)        │
                        │                              │
   Chrome tab/window ──▶│  • single source of truth    │
   events               │  • state in chrome.storage   │──┐ chrome.storage.local
                        │  • message-passing API       │  │  key: "tabosaurusState"
                        │  • URL-frequency tracking     │◀─┘
                        └──────────────┬───────────────┘
                                       │ chrome.runtime.sendMessage / onMessage
            ┌──────────────────────────┼──────────────────────────┐
            ▼                          ▼                          ▼
     sidebar/  (side panel)    dashboard/  (full page)     spotlight/  (command palette)
     project list +            heavy management: bulk      global hotkey finder over
     per-project tab view      move/close, stats,          open + saved tabs, history,
                               layouts, settings           and bookmarks
```

## `background.js` — the brain

The service worker is the **only** component that mutates state. Everything else asks it to. Key responsibilities:

- **State ownership.** A single `state` object (projects, tabs, settings, window layouts, stats, URL frequency) is loaded from `chrome.storage.local` under the key `tabosaurusState`, mutated in memory, and saved back (debounced via `schedSave`, or immediately via `commitSave`).
- **Tab/window event listeners.** `chrome.tabs.onCreated/onUpdated/onRemoved/onMoved/onAttached/onActivated` keep `state.tabs` in sync with the live browser and record load timings.
- **The history-vs-saved differentiator.** This is the heart of the product. When a tab closes (`onRemoved`), the entry is **kept** only if the user signalled intent (pinned, or filed into a non-Inbox project) *or* keeps returning to the URL (open frequency ≥ `settings.keepThreshold`, default 3). Otherwise it is discarded immediately so the Inbox doesn't fill with one-off browsing history. URL open-frequency is tracked in `state.urlStats`, keyed by a normalized URL (hash and trailing slash stripped) — see `normUrl`, `recordOpen`, `urlFrequency`, `isKeepWorthy`.
- **Message API.** A single `chrome.runtime.onMessage` handler implements every command the UIs can issue (see table below).
- **Navigation.** Owns the keyboard commands (`open-spotlight`, `open-dashboard`), the toolbar click, and spotlight injection.
- **One-time migration.** `migrateHistorySplit` upgrades pre-history-split installs: it seeds URL frequency from existing entries and collapses duplicate saved Inbox entries to one per URL.

## UI surfaces

| Surface | Files | Role |
|---|---|---|
| **Sidebar** | `sidebar/sidebar.{html,css,js}` | `chrome.sidePanel` (opened from Chrome's side panel menu; the toolbar icon opens the dashboard instead). Lists projects under a "Working in" banner; clicking a project swaps the panel to that project's tab list (jump, close, open all, side by side). Right-click a project for rename / recolor / park / sensitive / delete. |
| **Dashboard** | `dashboard/dashboard.{html,css,js}` | Full-page surface for heavy lifting: multi-select bulk move/close, dedupe, Inbox review, plus Stats, Layouts, and Settings views. |
| **Spotlight** | `spotlight/spotlight.{html,css,js}` + `spotlight/overlay.js` | Global command palette (Ctrl+Shift+K). Fuzzy search over open + saved tabs, plus Chrome history and bookmarks. The injected content script `spotlight/host.js` only toggles a full-viewport iframe of `spotlight/frame.html`, which loads `rank.js` + `overlay.js` as an extension page. This isolates keystrokes, input events and favicon/font loads from the host page, and `overlay.js` ignores untrusted (synthetic) key events; the iframe element carries the dim and blur, and the frame asks `host.js` to close it via `postMessage`. If framed, `toggleSensitiveSite` sends no URL (background uses `sender.tab.url`). `spotlight.html` is the full-page fallback for restricted pages (chrome://, web store, etc.). |

All three surfaces follow the same pattern: on load they call `getState` and render; they re-render on `chrome.storage.onChanged`; and every user action becomes a `chrome.runtime.sendMessage` to the background. They never write `chrome.storage` directly.

## Data model

Persisted under `chrome.storage.local["tabosaurusState"]`:

```
state = {
  projects:      { [id]: { id, name, color, createdAt, lastActiveAt, sensitive? } },   // 'inbox' always exists
  projectOrder:  [ projectId, ... ],                                       // 'inbox' first
  tabs:          { [entryId]: TabEntry },
  windowLayouts: { [projectId]: { windows: [ { tabIds[], bounds } ] } },   // for restore
  viewedProjectId,
  settings:      { ...DEFAULT_SETTINGS },
  stats:         { totalMerged, mergeEvents[] },
  urlStats:      { [normUrl]: { count, lastOpenedAt } },                   // the saved-vs-history signal
  migratedHistorySplit: true,
  sensitiveWindowId,   // runtime: the dedicated sensitive window (not exported)
  shareMode: { on, curtainTabId, prevActiveTabId },   // runtime (not exported)
}

TabEntry = {
  id, projectId, url, title, favIconUrl,
  addedAt, lastActiveAt, order, pinned,
  liveTabId,    // Chrome tab id if currently open, else null  ← the live/saved link
  liveWindowId, // Chrome window id if open, else null
  letter, cb, cf,                 // derived favicon-fallback colors
  firstLoadMs, restoreLoadMs, restoreCount, lastRestoreAt,  // load-timing stats
  kept,         // true once the entry survived a close as "saved"
  sensitive,    // derived: project marked sensitive or URL matches sensitiveUrls
  spotlightHidden, // derived: URL matches spotlightHideUrls; Spotlight skips it
  _countedUrl,  // internal: guards double-counting opens on SPA churn
}
```

`liveTabId` is the pivot of the whole design: a non-null value means "this saved entry is the same thing as a tab open right now," which powers focus-existing-tab (instead of duplicating) and dedupe.

See also: [Message API](message-api.md), [Settings](settings.md), [Sensitive tabs and Share mode](sensitive-tabs.md), [Development](development.md).
