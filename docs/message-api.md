# Message API

Every entry is `chrome.runtime.sendMessage({ type, ...args })` → `{ ok, ... }`.

**Sender rule.** Only extension pages (sender URL under `chrome-extension://<id>/`, including the Spotlight iframe) may send any message. Content scripts running in web pages may send only `openSpotlight` and `getTabMarker`; everything else gets `{ ok: false, error: 'forbidden' }`.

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
| `orderTabs` | `order` | Reorder each window's tabs to follow `order` (tab entry ids, sorted by color in the `/order` panel) via `chrome.tabs.move`. Pinned first, unlisted last; tabs never change windows. |
| `restoreProject` | `projectId` | Reopen a project's closed tabs (layout / lazy / all-at-once per settings). |
| `closeSafely` | — | Snapshot every project's window layout, then close all tabs — reopen later intact. |
| `parkProject` | `projectId` | Snapshot and close just one project's live tabs (entries kept); `restoreProject` reopens them. |
| `updateSettings` | `settings` | Merge into `state.settings`. |
| `getStarPrompt` | — | Returns `{ show, merged, projects }`: whether the one-time star note is due (see `starPrompt` in [Settings](settings.md)) and the local stats it quotes. |
| `answerStarPrompt` | `answer` | `'star'` or `'never'` stops the note for good; `'later'` snoozes it 30 days once, a second `'later'` stops it. Stored in `state.starPrompt`, which a Replace import keeps. |
| `setViewedProject` | `projectId` | Set the active project (the sidebar's "Working in" project, where new tabs land). |
| `setProjectSensitive` | `projectId, sensitive` | Mark/unmark a Project as sensitive; recomputes every entry's `sensitive` flag and routes tabs if the sensitive window is on. |
| `toggleSensitiveSite` | `url` | Add or remove `^https?://<host>/` in `sensitiveUrls`. Returns `{ added, pattern }`. |
| `setShareMode` | `on` | Enter/exit Share mode: curtain tab + minimize the sensitive window, LIVE badge, UIs hide sensitive entries. |
| `getTabMarker` | — (uses `sender.tab`) | Content script asks whether its tab gets the red favicon. |
| `exportData` | — | Returns a versioned JSON envelope (`{ format, version, exportedAt, state }`) of the full state. |
| `importData` | `payload, mode` | Restore from a backup. `mode` is `'replace'` (backup becomes the whole state) or `'merge'` (fold in: new projects added, tabs re-added with fresh ids, URL frequency accumulated). Imported entries have their live-tab links dropped. |

## Backup format

All data can be exported to and imported from a JSON file — the only supported way to move data between installs or across versions (there is no automatic data migration). It lives in the dashboard under **Settings → Backup & Restore**: *Export JSON* downloads a `tabosaurus-backup-<date>.json` envelope; *Import JSON* reads a file and asks whether to **Replace** (overwrite everything) or **Merge** (fold into current data). Backed by the `exportData` / `importData` handlers above.

See also: [Architecture](architecture.md), [Settings](settings.md).
