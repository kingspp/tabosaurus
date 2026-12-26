# Chrome Web Store listing: Tabosaurus

## Short description (<=132 chars)
Find any tab in one keystroke. Organize tabs into Projects and prune the rest. 100% local: no account, no sync, no server.

## Detailed description
Your tabs grew into something prehistoric. Tabosaurus finds any tab in one keystroke, organizes tabs into Projects, and prunes the rest. 100% local: no account, no sync, no server.

SPOTLIGHT: find any tab
Press Ctrl+Shift+K (Cmd+Shift+K on Mac) on any page. One search covers open tabs, saved tabs, bookmarks, and history. Enter jumps to the tab you already have open instead of opening a duplicate. Type / for commands: /merge, /sensitive, /organize, /stat, switch project, and more.

PROJECTS IN A SIDE PANEL
Vertical tabs grouped by Project (an initiative like "Kafka migration" that spans a notebook, a pull request, a console, and a doc). Tabs you keep returning to are saved; one-off browsing is discarded.

DASHBOARD: cleanup at scale
Review the Inbox, multi-select tabs into Projects, merge duplicate tabs and windows, group by name, kind, domain, date, window, or how often you open them. Park a project, or snapshot and close everything and reopen it later with background tabs left unloaded.

STATS
See how many tabs you would have open without Tabosaurus versus how many are open, estimated memory freed, and duplicates merged.

SHARE YOUR SCREEN WITHOUT THE SCRAMBLE
Mark a Project or site as sensitive. In Share mode those tabs are hidden from Spotlight, the dashboard, and bookmark and history search.

BACKUP & RESTORE
Export everything to JSON and import it to replace or merge.

PRIVACY
Everything is stored locally in your browser. Nothing is transmitted, sold, or shared. No analytics. Open source (MIT): https://github.com/kingspp/tabosaurus

## Single purpose
Tabosaurus helps you find, organize, and clean up your open browser tabs by grouping them into Projects, with a keyboard-driven search over open tabs, saved tabs, bookmarks, and history.

## Permission justifications

| Permission | Justification (paste into form) |
|---|---|
| `tabs` | Reads the URL, title, and state of open tabs to list them in the side panel/dashboard, search them in Spotlight, and merge duplicates. Used in background.js:157 (`chrome.tabs.query`) and background.js:1043 (`tabs.onUpdated`). |
| `storage` | Stores Projects, saved tabs, and settings locally in `chrome.storage.local`; nothing leaves the device. background.js:180 (read), background.js:403 (write). |
| `sidePanel` | Hosts the main vertical-tab Project view in Chrome's side panel. background.js:1985 (`chrome.sidePanel.setPanelBehavior`); panel is `sidebar/sidebar.html`. |
| `commands` | Keyboard shortcuts for Spotlight, dashboard, cycling Projects, and Share mode. background.js:1158 (`chrome.commands.onCommand`). |
| `windows` | Focuses, creates, and minimizes windows to switch Projects, park/restore them, and run Share mode. background.js:594 (`chrome.windows.getAll`), background.js:613 (`windows.update`). |
| `scripting` | Injects the Spotlight overlay (`spotlight/host.js`) and the project-name toast into the current page when the user presses the shortcut or switches Projects. background.js:1217 and background.js:492 (`chrome.scripting.executeScript`). |
| `activeTab` | Lets the Spotlight keyboard shortcut (a `chrome.commands` event) inject the overlay into the current tab via `chrome.scripting.executeScript` (background.js:1217) even when the user has limited Tabosaurus's site access to "on click" or specific sites in Chrome's extension settings. |
| `history` | Read-only search of browsing history so Spotlight can show history results; also deletes a single entry only when the user removes it from Spotlight. background.js:1364 (`chrome.history.search`), background.js:1357 (`history.deleteUrl`). |
| `bookmarks` | Read-only search of bookmarks so Spotlight can show them as results. background.js:1395 (`chrome.bookmarks.search`). |
| `favicon` | Shows site icons next to tabs via Chrome's local `_favicon` cache. dashboard/dashboard.js:759. |
| Host permission `<all_urls>` | Required so the Spotlight overlay and project indicator can appear on whichever page the user is on, and so `chrome.scripting` can inject into it. No page content is read or sent anywhere. Used by background.js:1217 and the content script below. |
| Content script `page-indicator.js` (`<all_urls>`) | Draws a small corner pill showing the current tab's Project name, using only data from the extension's own local state. page-indicator.js:1-12 (top frame only), requests state via `chrome.runtime.sendMessage` at page-indicator.js:180. |

## Privacy practices tab

- Single purpose: see above.
- Remote code: **No** (all code is packaged; no remote scripts, no eval of fetched code).
- Data categories handled (check these):
  - **Web history** (browsing history search; tab URLs and visit counts)
  - **Website content** (tab titles/URLs and bookmarks, read as metadata only; page content is not read)
  - **Personal communications, location, health, financial, authentication, user activity**: not collected. Do not check them.
- Data handling disclosures: all data stays on the user's device; none is transmitted off-device.
- Certifications (check all three):
  - Not sold or transferred to third parties outside approved use cases.
  - Not used or transferred for purposes unrelated to the item's single purpose.
  - Not used or transferred to determine creditworthiness or for lending.
- Privacy policy URL: https://kingspp.github.io/tabosaurus/privacy.html

## Other fields
- Category: **Productivity** (subcategory: Workflow & Planning if offered).
- Reviewer test instructions: none needed. No login, no account, no backend. Optional note: "Open several tabs, press Ctrl/Cmd+Shift+K to try Spotlight; click the toolbar icon for the side panel."
