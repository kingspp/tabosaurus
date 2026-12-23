# Sensitive tabs, sensitive window, and Share mode — design + build plan

Date: 2026-12-23. Status: approved and implemented on `feature/sensitive-share-mode` (not yet verified in real Chrome).

## Problem

The owner screen-shares (sometimes the whole desktop, sometimes one Chrome window) and uses Chrome vertical tabs, switching tabs through Tabosaurus Spotlight. Sensitive content (PHI, prod consoles) ends up on screen when switching tabs. Chrome cannot detect screen sharing, so protection is (1) always-on separation and (2) an explicit Share mode.

## Success criteria

- A tab is **sensitive** if its Project is marked sensitive or its URL matches a `sensitiveUrls` regex.
- With `sensitiveWindow` on, sensitive tabs live in one Tabosaurus-managed window, so sharing the work window is safe without any extra step.
- Share mode (hotkey / Spotlight) hides the sensitive window (curtain tab + minimize + re-minimize on focus), shows a LIVE badge, and Tabosaurus UIs render no sensitive entries.
- All new behavior is behind settings that default to current behavior. `npm test` is green, with new tests that fail if the feature breaks.

## Non-goals (v1)

Strict mode (park instead of minimize), per-project windows, masking page content, hiding Chrome's own UI (omnibox, History menu), automatic share detection.

## Known limits (documented, not fixed)

- A page navigated to a sensitive URL in the work window paints briefly before it is moved.
- A minimized window can appear in macOS App Exposé. Recommend macOS "Minimize windows into application icon" and turning off notifications while sharing.
- UIs receive full state (`getState` / `storage.onChanged`); Share mode hiding is at render time. Nothing sensitive is drawn, but data is present in extension memory (isolated from pages).

---

## Contracts (all workers honor these; changes come back to the architect)

### State (background.js)

```
DEFAULT_SETTINGS += {
  sensitiveMarkers: true,   // red favicon on sensitive tabs (inert until something is marked)
  sensitiveWindow:  false,  // auto-move sensitive tabs into one dedicated window
  sensitiveUrls:    [],     // regex strings, validated like mergeCloseUrls
}
project.sensitive?: boolean            // absent = false
entry.sensitive:   boolean             // DERIVED by background; UIs only read it
state.sensitiveWindowId: number|null   // default null; runtime, not imported
state.shareMode: { on: boolean, curtainTabId: number|null, prevActiveTabId: number|null }
                                       // default {on:false,curtainTabId:null,prevActiveTabId:null}; not imported
```

`isSensitive(entry) = !!state.projects[entry.projectId]?.sensitive || sensitiveMatcher(entry.url)` where `sensitiveMatcher` = the generalized `mergeCloseMatcher` (one helper `urlMatcher(list)`, used by both).

UI rule: `hide = state.shareMode?.on === true`. When `hide`, UIs drop entries with `entry.sensitive` and projects with `project.sensitive`.

### New messages

| type | args | effect / response |
|---|---|---|
| `setProjectSensitive` | `projectId, sensitive` | Set flag (not on missing project → `{ok:false,error}`), recompute all entries, route if `sensitiveWindow`. `{ok:true}` |
| `toggleSensitiveSite` | `url` | Pattern `^https?://<escaped host>/`. Add if absent, remove if present. Recompute + route. `{ok:true, added, pattern}`; non-http(s) url → `{ok:false,error}` |
| `setShareMode` | `on` | Enter/exit Share mode (below). `{ok:true, on}` |
| `getTabMarker` | — (uses `sender.tab.id`) | `{ok:true, sensitive}` where sensitive = entry.sensitive && settings.sensitiveMarkers |

Background → content script push: `chrome.tabs.sendMessage(tabId, {type:'tabosaurusMarker', sensitive})` when a live entry's effective marker value changes. Errors swallowed (tab may have no content script).

### Changed messages

- `updateSettings`: validate `sensitiveUrls` exactly like `mergeCloseUrls`. If `sensitiveUrls` or `sensitiveMarkers` changed → recompute + push markers. If `sensitiveWindow` turned on (or `sensitiveUrls` changed while on) → sweep.
- `assignTab` / `assignTabs`: recompute moved entries; route if on.
- `focusTab`, `restoreProject`, `openUrl`: when Share mode is on and target is sensitive (entry.sensitive / any tab in a sensitive project / url matches `sensitiveUrls`) → `{ok:false, error:'hidden-while-sharing'}` and do nothing.
- `searchHistory`, `searchBookmarks`: when Share mode is on, drop results whose url matches `sensitiveUrls` or whose `normUrl` equals the `normUrl` of any sensitive entry.
- `mergeWindows`: the sensitive window can never be the target. From the sensitive window, only tabs with a tracked, non-sensitive entry are moved (sensitive tabs, the curtain and untracked tabs stay). Afterwards, if `sensitiveWindow` is on, sweep. With `sensitiveWindowId === null` behavior is unchanged.
- `updateActionBadge`: Share mode on → text `LIVE`, color `#E24B4A`, title `Tabosaurus — Share mode on`.
- `syncPageIndicator`: Share mode on and viewed project sensitive → `name: null` (payload shape unchanged).

### Routing (sensitive window)

`routeSensitive(entry)` — only when `settings.sensitiveWindow`, `entry.sensitive`, `entry.liveTabId != null`, and `entry.liveWindowId !== state.sensitiveWindowId`:
1. If `sensitiveWindowId` is set and `windows.get` succeeds → `tabs.move([tabId], {windowId, index:-1})`. Else → `windows.create({tabId, focused: !shareMode.on})`, store id.
2. Update `entry.liveWindowId`.
3. Share mode off → `tabs.update(tabId,{active:true})` + `windows.update(id,{focused:true})`. Share mode on → `tabs.update(curtainTabId,{active:true})` (if set) + `windows.update(id,{state:'minimized'})`.

Triggers: `onUpdated` when `changeInfo.url` applied (and the unknown-tab create branch), `assignTab(s)`, `setProjectSensitive`, `toggleSensitiveSite`, `updateSettings` sweep, Share mode enter, after `mergeWindows`. **Not** triggered from `onAttached`/`onMoved` (a user drag in or out is respected until that tab navigates or the next sweep). `sweepSensitive()` = route every live sensitive entry.

**Move-out (normal tabs):** a non-sensitive live entry inside the sensitive window whose URL is http(s) moves to the work window: the last focused normal window other than the sensitive one (tracked in `windows.onFocusChanged`), else any other normal window, else `windows.create({tabId})`. If the tab was active and Share mode is off, the user follows it (activate + focus). Blank new tabs stay until a URL is typed. Same triggers, so sweeps (including Share mode enter) also clear leftover normal tabs, without focusing.

`chrome.windows.onRemoved` (top level): id === `sensitiveWindowId` → null. Startup (`onStartup`/`onInstalled` after `syncLiveTabs`): if stored id is not a live normal window, adopt a normal window whose tracked tabs are all sensitive (≥1), else null.

### Share mode

Enter (`setShareMode {on:true}` or command `toggle-share-mode` or Spotlight):
1. `shareMode.on = true`. If `sensitiveWindow` on: `sweepSensitive()`.
2. If `sensitiveWindowId` valid: remember its active tab as `prevActiveTabId`; `tabs.create({windowId, url: getURL('share/curtain.html'), active:true})` → `curtainTabId`; `windows.update(id,{state:'minimized'})`.
3. `commitSave()` (badge → LIVE).

Guard: top-level `chrome.windows.onFocusChanged` → `if (!state) await loadState()`; if `shareMode.on && winId === sensitiveWindowId` → `windows.update(winId,{state:'minimized'})`.

Exit: `shareMode.on=false`; if window valid: `windows.update(id,{state:'normal'})`, re-activate `prevActiveTabId` (ignore errors), `tabs.remove(curtainTabId)` (ignore errors); clear ids; `commitSave()`.

Startup with `shareMode.on` (browser restarted mid-share): re-run enter steps 2–3 (fail closed).

Without `sensitiveWindow`: Share mode still does LIVE badge, UI hiding, refusals, search filtering.

### Manifest / new files

- `commands.toggle-share-mode` with description "Toggle Share mode" and **no** `suggested_key` (4-key limit).
- `share/curtain.html` + `share/curtain.css`: static page, `<title>Hidden while sharing</title>`, centered "Hidden while sharing — turn off Share mode to show these tabs", themed with CSS variables for light/dark. Not in `web_accessible_resources`.

### Content script marker (page-indicator.js)

On load (top frame only, existing guard): `chrome.runtime.sendMessage({type:'getTabMarker'})`; listen for `{type:'tabosaurusMarker'}`. When sensitive: replace favicons with a red square data-URL `<link rel="icon">` (generated via canvas or inline SVG data URL, color `#E24B4A`), stash the original `link[rel~=icon]` elements, and use a MutationObserver on `<head>` to re-assert if the site swaps its icon. When not sensitive: remove ours and restore the originals. Must not listen to `storage.local`.

### UIs

- **Spotlight** (`spotlight/rank.js`, `overlay.js`, `spotlight.js` — both copies): rank.js `getPinnedTabs`/`getTabResults` skip `entry.sensitive` when `state.shareMode?.on`; notification accessors in both files likewise. Lock icon (🔒 glyph consistent with existing glyph style) on sensitive tab rows when not hidden. Two COMMANDS appended in both files: `{glyph:'🔒', label:'Mark this site sensitive', action:'toggleSensitiveSite'}` (overlay sends `location.href`; spotlight.js sends the current-tab entry url, else shows "Not available on this page"), and `{glyph:'◉', label: shareMode.on ? 'Stop Share mode' : 'Start Share mode', action:'toggleShareMode'}`. spotlight.js history must go through the `searchHistory` background message (not `chrome.history.search` directly).
- **Sidebar**: ctx item `🔒 Mark as sensitive` / `🔓 Unmark sensitive` for non-inbox projects → `setProjectSensitive`. Lock glyph on sensitive project rows. When hidden: skip sensitive projects and sensitive tabs.
- **Dashboard**: `SETTINGS_SPEC` group `Privacy and sharing`: `sensitiveWindow` (toggle), `sensitiveMarkers` (toggle), `sensitiveUrls` (textarea, desc mentions `/sensitive` in Spotlight and the shortcut page `chrome://extensions/shortcuts`). Project menu gets the same Mark/Unmark item if a project menu exists. When hidden: filter in `tabsOf` and `renderSidebar`.

---

## Task cards

### Card 1 — Engineer: background + harness + tests (critical path)
- Goal: implement every background contract above, plus curtain page and manifest command, with tests.
- Owns: `background.js`, `tests/chrome-mock.js`, `tests/fixtures.js`, new `tests/sensitive.test.js`, new `tests/share-mode.test.js`, `manifest.json` (commands only), new `share/curtain.html`, `share/curtain.css`.
- Must not touch: UI folders, `page-indicator.js`, `CHANGELOG.md`, `dashboard/changelog-data.js`, `package.json`, manifest `version`.
- Mock additions needed: `windows.onFocusChanged`/`onRemoved` + `fire` mappings; `windows.create({tabId})` moves the tab; `windows.update` persists `state`/`focused`; `windows.get` throws for unknown ids and reports `state`; `tabs.sendMessage` recorded; `action.setBadgeText` recorded; seedable `history.search`/`bookmarks.search`; `fire` for `command` and `onStartup`. Keep existing tests green.
- Done when: `npm test` green; new tests cover sensitive flag (project + regex), routing move/create, assign triggers, merge keeps sensitive tabs in place and never targets the sensitive window, Share mode enter/exit (curtain create, minimize, restore), focus guard re-minimizes, `focusTab` refusal, history filter, LIVE badge, `getTabMarker`, settings validation, keep-vs-discard unaffected by moves. Each new test verified to fail when its code is reverted.

### Card 2 — Engineer: favicon marker
- Owns: `page-indicator.js` only. Implements the content-script contract. Done when: script loads without errors in a syntax check (`node --check`), behavior described in a short report; no storage.local listener.

### Card 3 — Engineer: Spotlight
- Owns: `spotlight/rank.js`, `spotlight/overlay.js`, `spotlight/spotlight.js`, `spotlight/spotlight.css`, `tests/spotlight-rank.test.js`. Done when: rank tests extended (hidden when share on, shown otherwise) and `npm test` green for spotlight tests.

### Card 4 — Engineer: sidebar + dashboard
- Owns: `sidebar/*`, `dashboard/dashboard.js`, `dashboard/dashboard.css`, `dashboard/dashboard.html`. Must not touch `dashboard/changelog-data.js`. Done when: `node --check` passes and report lists each change.

### Card 5 — Intern (after 1–4): docs
- Update `README.md` (message API table, settings list, data model) and `AGENTS.md` (note that windows may now be reorganized only behind `sensitiveWindow`).

Cards 1–4 have disjoint files and run in parallel against these contracts. Architect reviews diffs, runs `npm test`, then the owner tests in Chrome (manual checklist below).

## Manual checklist (owner, real Chrome)

1. Mark a project sensitive → its tabs show red favicons.
2. Enable Sensitive window → they move into one window without reloading.
3. `/sensitive` on a site → pattern appears in Settings; tab moves.
4. Start Share mode → window shows curtain and minimizes; LIVE badge; Spotlight hides sensitive entries; clicking Chrome's Window menu entry re-minimizes it.
5. Open a sensitive link mid-share → it lands in the hidden window.
6. Stop Share mode → window returns with previous tab active, curtain closed.
7. Merge windows including the sensitive window → normal tabs move out; sensitive tabs stay.
