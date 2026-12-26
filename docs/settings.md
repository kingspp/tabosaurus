# Settings

Every setting lives in `state.settings`, seeded from `DEFAULT_SETTINGS` in `background.js` and changed through the `updateSettings` message. Users edit them in the dashboard under **Settings**. New opinionated behavior ships behind a flag here, defaulting to the old behavior.

| Key | Default | Dashboard label | Effect |
|---|---|---|---|
| `restoreWindowLayout` | `true` | _(not in UI)_ | Reopen each project with tabs back in the windows they came from. |
| `restoreWindowBounds` | `true` | _(not in UI)_ | Place windows where they were. Off = the OS positions them. |
| `lazyRestore` | `true` | _(not in UI)_ | Load restored tabs when first clicked (background tabs are discarded on creation). Off = open all at once. |
| `routingMode` | `'project'` | New-tab routing | Where new tabs land: `'project'` (the active project) or `'inbox'`. |
| `focusExistingTab` | `true` | Focus existing tab | Jump to an already-open tab instead of duplicating it. |
| `openSideBySide` | `true` | "Open side by side" helper | Snap selected tabs into tiled windows. |
| `confirmBulkClose` | `true` | Confirm before bulk close | Ask before closing several tabs at once. |
| `pageIndicator` | `true` | On-page project indicator | Show the active-project pill on every page (`page-indicator.js`). |
| `theme` | `'system'` | (top-bar theme button) | `'system'`, `'light'` or `'dark'`. |
| `keepThreshold` | `3` | Keep after N opens | A closed Inbox tab is saved once its URL has been opened this many times. Pinned or filed tabs are always kept. |
| `spotlightResultLimit` | `10` | Spotlight default results | How many tabs Spotlight shows with an empty query. |
| `flagNotificationTabs` | `true` | Flag tabs needing attention | Put tabs with an unread badge in their title, or playing audio, at the top of Spotlight. |
| `inheritOpenerProject` | `true` | Links follow their project | A tab opened from another tab joins that tab's project. |
| `spotlightProjectBoost` | `true` | Prioritize current project | Spotlight ranks the current project's tabs first (a boost, not a filter; not applied from Inbox). |
| `numberedTabShortcuts` | `false` | Numbered tab shortcuts | Show 1–5 badges on Spotlight results; press the number to jump. |
| `mergeCloseUrls` | `[]` | Close on merge (URL patterns) | Regex strings. "Merge duplicates" also closes tabs (tracked or not) whose URL matches. The tab you're looking at is never closed. |
| `sensitiveMarkers` | `true` | Red favicon on sensitive tabs | Replace a sensitive tab's favicon with a red square. |
| `sensitiveWindow` | `false` | Sensitive window | Keep sensitive tabs in one dedicated window. See [Sensitive tabs and Share mode](sensitive-tabs.md). |
| `sensitiveUrls` | `[]` | Sensitive sites (URL patterns) | Regex strings; matching tabs are sensitive. |
| `starPrompt` | `true` | Ask for a GitHub star | One-time dashboard note asking for a star, shown after 7 days once ≥25 tabs merged or ≥3 projects. Nothing is sent anywhere. On by default as a deliberate exception to "new behavior defaults off". |
| `spotlightHideUrls` | `[]` | Hide from Spotlight (URL rules) | `{type, value, enabled}` rules, same format as above. Matching tabs are hidden from every Spotlight list and search; they stay in their projects. |

Invalid regex patterns are dropped when saved (`cleanRegexList`).
