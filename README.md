# Tabosaurus

> Your tabs grew into something prehistoric. Organize, find, and prune your open tabs — all local, no sync, no server.

Tabosaurus is a Manifest V3 Chrome extension that acts as an **active, live tab manager**. The unit of organization is a **Project** (an initiative like "Kafka migration" that spans a Databricks notebook, a GitHub PR, an AWS console, and a doc). It is deliberately *not* a session archive or bookmark manager — persistence is a safety net, not the main event.

The full product rationale lives in [`../tab-manager-design-brief.md`](../tab-manager-design-brief.md). This README is the engineering map.

## Constraints (these are load-bearing — don't break them)

- **Local-only.** Tab URLs never leave the machine. State lives in `chrome.storage.local`. No account, no server, no cloud sync.
- **Free / no dependencies.** Vanilla JS, no build step, no npm packages at runtime. The only `package.json` exists so Node can run the tests (see below).
- **Chrome, single profile.** No cross-device sync, no collaboration.
- **Does not implement tab suspension** — defers to Chrome's built-in Memory Saver.
- **Does not use Chrome native tab groups** — the owner doesn't use them.
- **Light & dark themed** via CSS variables; follows the system theme with a manual override.

## Architecture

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
     slim project rail +       heavy management: bulk      global hotkey finder over
     per-project tab popover   move/close, stats,          open + saved tabs, history,
                               layouts, settings           and bookmarks
```

### `background.js` — the brain

The service worker is the **only** component that mutates state. Everything else asks it to. Key responsibilities:

- **State ownership.** A single `state` object (projects, tabs, settings, window layouts, stats, URL frequency) is loaded from `chrome.storage.local` under the key `tabosaurusState`, mutated in memory, and saved back (debounced via `schedSave`, or immediately via `commitSave`).
- **Tab/window event listeners.** `chrome.tabs.onCreated/onUpdated/onRemoved/onMoved/onAttached/onActivated` keep `state.tabs` in sync with the live browser and record load timings.
- **The history-vs-saved differentiator.** This is the heart of the product. When a tab closes (`onRemoved`), the entry is **kept** only if the user signalled intent (pinned, or filed into a non-Inbox project) *or* keeps returning to the URL (open frequency ≥ `settings.keepThreshold`, default 3). Otherwise it is discarded immediately so the Inbox doesn't fill with one-off browsing history. URL open-frequency is tracked in `state.urlStats`, keyed by a normalized URL (hash and trailing slash stripped) — see `normUrl`, `recordOpen`, `urlFrequency`, `isKeepWorthy`.
- **Message API.** A single `chrome.runtime.onMessage` handler implements every command the UIs can issue (see table below).
- **Navigation.** Owns the keyboard commands (`open-spotlight`, `open-dashboard`), the toolbar click, and spotlight injection.
- **One-time migration.** `migrateHistorySplit` upgrades pre-history-split installs: it seeds URL frequency from existing entries and collapses duplicate saved Inbox entries to one per URL.

### UI surfaces

| Surface | Files | Role |
|---|---|---|
| **Sidebar** | `sidebar/sidebar.{html,css,js}` | Always-on `chrome.sidePanel`. Slim rail of projects; clicking a project opens a popover of its tabs for quick jump/close. |
| **Dashboard** | `dashboard/dashboard.{html,css,js}` | Full-page surface for heavy lifting: multi-select bulk move/close, dedupe, Inbox review, plus Stats, Layouts, and Settings views. |
| **Spotlight** | `spotlight/spotlight.{html,css,js}` + `spotlight/overlay.js` | Global command palette (Ctrl+Shift+K). Fuzzy search over open + saved tabs, plus Chrome history and bookmarks. `overlay.js` is injected into the active tab as a frameless overlay; `spotlight.html` is the full-page fallback for restricted pages (chrome://, web store, etc.). |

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
  _countedUrl,  // internal: guards double-counting opens on SPA churn
}
```

`liveTabId` is the pivot of the whole design: a non-null value means "this saved entry is the same thing as a tab open right now," which powers focus-existing-tab (instead of duplicating) and dedupe.

## Message API (background commands)

Every entry is `chrome.runtime.sendMessage({ type, ...args })` → `{ ok, ... }`.

| Type | Args | Effect |
|---|---|---|
| `getState` | — | Returns the full `state`. |
| `openSpotlight` / `openDashboard` | — | Open those surfaces. |
| `openUrl` | `url` | Open a new tab. |
| `getDuplicateCount` | — | `{ dupUrls, extraTabs }` preview of what dedupe would remove. |
| `mergeDuplicates` | — | Close/remove duplicate tabs by URL; returns `{ merged }`. |
| `searchHistory` | `query, maxResults` | `chrome.history` search, favicon-enriched. |
| `searchBookmarks` | `query, maxResults` | `chrome.bookmarks` search, favicon-enriched. |
| `deleteHistory` | `url` | Remove a URL from Chrome history. |
| `createProject` / `renameProject` / `recolorProject` / `deleteProject` / `reorderProjects` | various | Project CRUD. Deleting a project reassigns its tabs to Inbox; Inbox can't be deleted. |
| `assignTab` / `assignTabs` | `tabEntryId(s), toProjectId` | File tabs into a project. |
| `focusTab` | `tabEntryId` | Focus the live tab if open, else open a fresh one. While sharing, refuses sensitive targets with `{ ok:false, error:'hidden-while-sharing' }` (also `openUrl`, `restoreProject`). |
| `closeTab` / `bulkCloseTabs` | `tabEntryId(s)` | Close live tabs; bulk-close keeps entries as saved. |
| `removeTabEntries` | `tabEntryIds` | Delete entries entirely (closing any live tabs). |
| `openSideBySide` | `tabEntryIds` | Open selected tabs in snapped side-by-side windows. |
| `mergeWindows` | `windowIds?` | Consolidate the given windows into one (the window with the most tabs is the target, via `chrome.tabs.move`). The dashboard derives `windowIds` from the multi-selected tabs; omitting it merges every normal window. Never targets the sensitive window; sensitive tabs stay in it. |
| `restoreProject` | `projectId` | Reopen a project's closed tabs (layout / lazy / all-at-once per settings). |
| `closeSafely` | — | Snapshot every project's window layout, then close all tabs — reopen later intact. |
| `parkProject` | `projectId` | Snapshot and close just one project's live tabs (entries kept); `restoreProject` reopens them. |
| `updateSettings` | `settings` | Merge into `state.settings`. |
| `setViewedProject` | `projectId` | Track which project the rail is viewing. |
| `setProjectSensitive` | `projectId, sensitive` | Mark/unmark a Project as sensitive; recomputes every entry's `sensitive` flag and routes tabs if the sensitive window is on. |
| `toggleSensitiveSite` | `url` | Add or remove `^https?://<host>/` in `sensitiveUrls`. Returns `{ added, pattern }`. |
| `setShareMode` | `on` | Enter/exit Share mode: curtain tab + minimize the sensitive window, LIVE badge, UIs hide sensitive entries. |
| `getTabMarker` | — (uses `sender.tab`) | Content script asks whether its tab gets the red favicon. |
| `exportData` | — | Returns a versioned JSON envelope (`{ format, version, exportedAt, state }`) of the full state. |
| `importData` | `payload, mode` | Restore from a backup. `mode` is `'replace'` (backup becomes the whole state) or `'merge'` (fold in: new projects added, tabs re-added with fresh ids, URL frequency accumulated). Imported entries have their live-tab links dropped. |

## Settings (`DEFAULT_SETTINGS`)

`restoreWindowLayout` (on), `restoreWindowBounds` (on), `lazyRestore` (on), `routingMode` ('inbox'), `focusExistingTab` (on), `openSideBySide` (on), `confirmBulkClose` (on), `sidebarCollapsed` (off), `theme` ('system'), `keepThreshold` (3), `sensitiveMarkers` (on), `sensitiveWindow` (off), `sensitiveUrls` ([] — regex strings). New behaviors should ship behind a setting flag.

## Sensitive tabs and Share mode

For screen sharing. A tab is **sensitive** if its Project is marked sensitive (sidebar or dashboard Project menu, "Mark as sensitive") or its URL matches a `sensitiveUrls` pattern (Spotlight `/` → "Mark this site sensitive", or Settings → Privacy and sharing). Sensitive tabs get a red favicon (`sensitiveMarkers`, on by default).
- With the opt-in `sensitiveWindow` setting, sensitive tabs are moved, without reloading, into one dedicated Tabosaurus window. A normal tab that loads a page in that window moves to your last-used other window, and you go with it; a blank new tab stays until you type a URL. A tab you drag by hand stays put until it navigates or the next sweep.
- **Share mode** (Spotlight "Start Share mode", or the `toggle-share-mode` command) minimizes that window behind a curtain tab, shows a LIVE badge, and hides sensitive entries in the Tabosaurus UIs. It also refuses to focus, open, or restore sensitive tabs. The command has no default key; set one at `chrome://extensions/shortcuts`.
- Known limits: a page navigated to a sensitive URL in the work window paints briefly before it is moved. A minimized window can appear in macOS App Exposé, so set "Minimize windows into application icon" and turn off notifications while sharing. UIs still receive full state in extension memory (nothing sensitive is drawn). Chrome's own UI (omnibox, History menu) is not hidden.
- Tests: `tests/sensitive.test.js`, `tests/share-mode.test.js`.

## Backup & restore

All data can be exported to and imported from a JSON file — the only supported way to move data between installs or across versions (there is no automatic data migration). It lives in the dashboard under **Settings → Backup & Restore**: *Export JSON* downloads a `tabosaurus-backup-<date>.json` envelope; *Import JSON* reads a file and asks whether to **Replace** (overwrite everything) or **Merge** (fold into current data). Backed by the `exportData` / `importData` handlers above.

## Install & develop

See [`INSTALL.md`](INSTALL.md). In short: `chrome://extensions` → Developer mode → Load unpacked → select this `tabosaurus/` folder. After editing code, click the reload (↻) icon on the extension card.

## Tests

Zero-dependency, runs on Node's built-in test runner:

```
cd tabosaurus
npm test          # or: node --test
```

The suite drives the **real** `background.js` against an in-memory fake of the Chrome API — no source changes, no mocks of our own logic. See [`tests/README.md`](tests/README.md) for how it works and how to add tests. **Adding a test for any new message handler or state-mutating behavior is expected** (see [`AGENTS.md`](AGENTS.md)).
