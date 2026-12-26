# Changelog

## 0.4.7

- Tooling: `manage.py` (Python 3, stdlib only, dev-only). `check` runs the PR
  checks locally (fragment format via `scripts/release.mjs --check`, no version
  bump in the branch, warns on a missing fragment), checks that the manifest,
  `package.json` and `CHANGELOG.md` agree and that every manifest-referenced
  file is in the store zip, then runs the tests. `build X.Y.Z` rebuilds the
  store zip from tag `vX.Y.Z` with UTC timestamps, byte-identical to the zip
  on the GitHub Release. The release skill uses both.

## 0.4.6

- Release: versions and changelogs are now written by CI after merge to
  `main`, never by hand in a branch. Each PR adds a `changes/<branch>.md`
  fragment (format in `changes/README.md`). On merge,
  `.github/workflows/release.yml` runs `scripts/release.mjs`. The script bumps
  `manifest.json` and `package.json` (the highest pending `bump` wins), writes
  `CHANGELOG.md` and `dashboard/changelog-data.js`, and deletes the fragments.
  The workflow then commits `Release x.y.z`, tags `vx.y.z`, and publishes a
  GitHub Release with the Chrome Web Store zip attached.
- CI: `.github/workflows/pr.yml` runs `npm test` on every PR, validates
  fragments, and fails if a PR edits the version or adds no fragment. The
  `skip-release` label skips the last two checks.
- The `/release` skill now writes a fragment instead of bumping the version.
- Tests: `tests/release.test.js` runs the script against the real changelog
  files.

## 0.4.5

- Chrome Web Store preparation. Tabosaurus is in review for the store.
- Docs: `INSTALL.md` explains how to move from the unpacked copy to the store
  version, using Export and Import JSON.
- Website: new privacy policy page (`docs/privacy.html`), linked from the
  site footer.
- Store: listing copy and screenshots in `store/`.
- Release: `/release` builds a store zip (`release/tabosaurus-<version>.zip`)
  from the release commit with `git archive`.
- Dashboard: the Settings Shortcuts list labels the toolbar icon command as
  "Open Tabosaurus (toolbar icon)" instead of `_execute_action`. Unset
  shortcuts show "Not set", and the reason is in a tooltip.
- Dashboard: shortcut keys are right-aligned in monospace.
- README: install section notes the store review.

## 0.4.4

- New: `starPrompt` setting (default `true`). This is a deliberate,
  owner-approved exception to "new behavior defaults off". Tabosaurus is 100%
  local and cannot see its users, so the dashboard asks once, after the user has
  had a week of use, whether they would star it on GitHub.
- New messages: `getStarPrompt` returns `{show, merged, projects}`.
  `answerStarPrompt` takes `'star'` or `'never'` (ends the prompt), or `'later'`
  (snoozes for 30 days once; a second `'later'` ends it).
- State: `state.starPrompt` is preserved across Replace import.
- Trigger: the prompt is due after 7 days, once at least 25 tabs are merged or
  at least 3 projects exist.
- Dashboard: the shared `openModal` helper now backs both the changelog and the
  star modal. A star line appears in the changelog modal footer, the Settings
  footer, the sidebar "Star on GitHub" tooltip, the README and the website.
- Privacy: nothing is sent off the machine.
- Tests: `tests/star-prompt.test.js`.

## 0.4.3

- Security: Spotlight on web pages runs in an isolated extension iframe
  (`spotlight/host.js` loads `spotlight/frame.html`). Page scripts can no
  longer read typed input, observe favicon requests, or inject key events.
  Untrusted key events are ignored.
- Security: project colors are validated as hex on create, recolor, import and
  load. UIs escape colors and unread counts.
- Security: `web_accessible_resources` is narrowed to `spotlight/frame.html`
  with `use_dynamic_url`, so websites can no longer load the dashboard.
- Security: `background.js` refuses messages from web-page content scripts
  except `openSpotlight` and `getTabMarker`.
- Security: `javascript:`, `data:`, `blob:` and `filesystem:` URLs are blocked
  when opening or restoring tabs.
- Changed: Geist fonts are bundled in `fonts/` (SIL OFL). No page contacts
  Google Fonts.
- Changed: imported backups use the same settings limits as the Settings
  screen. Stats and per-tab runtime fields are sanitized.
- Tests: `tests/security.test.js`, `tests/spotlight-host.test.js` and
  `tests/no-remote-fonts.test.js` cover the hardening.

## 0.4.2

- Perf: startup sync (`syncLiveTabs`, run on browser start, install/update and
  import) is linear instead of quadratic. It builds an open-tab-id map and a
  normUrl -> closed-entries index once. Sync at 5k tabs went from ~3.6 s to
  ~27 ms. Added a startup-sync scaling guard in `tests/perf/perf.test.js` and a
  `startup` row in `bench.js`.
- New: `urlStats` (per-URL open counts) is pruned on load. A count is dropped
  when it is below `keepThreshold`, has not been opened in
  `urlStatsRetentionDays` (new setting, default 90, 0 = off), and is not the URL
  of any tab entry. Counts at or above `keepThreshold` are never pruned. There
  is no Settings UI control for this.
- Fix: `commitSave` survives a rejected storage write (e.g. the ~10 MB quota). It
  logs the error, prunes all low-count `urlStats` regardless of age, and retries
  once, instead of silently stopping persistence.
- Changed: `onUpdated` only schedules a save when persisted state changed.
  Status-only updates no longer rewrite state or re-render open UIs.
- Docs: README update.
- Tests: `tests/lifecycle.test.js` and `tests/onupdated-saves.test.js` cover the
  pruning, the rejected-write retry and the no-op `onUpdated` saves.

## 0.4.1

- New: `spotlightHideUrls` setting (URL rules, same `{type, value, enabled}`
  shape as `sensitiveUrls`), edited under "Hide from Spotlight" in the
  dashboard's URL rules. Tabs matching an enabled rule are hidden from
  Spotlight search, recents, pinned and notification lists. They stay in
  their projects.
- Backend: `refreshSensitive` derives `entry.spotlightHidden` from the rules,
  like `entry.sensitive`. It is recomputed when the rules change, and
  `updateSettings` and `sanitizeImported` clean the list.
- Backend: `spotlight/rank.js` filters `spotlightHidden` tabs out of every
  list, in addition to Share-mode sensitive tabs.
- Tests: `tests/sensitive.test.js` and `tests/spotlight-rank.test.js` cover the
  rule matching and the Spotlight filter.

## 0.4.0

- New: Spotlight `/stat` command ("Open statistics") opens the dashboard on
  its Statistics view. The dashboard reads `#stats` from its URL, and the
  `openDashboard` message takes an optional `view`. If a dashboard tab is
  already open, it is re-targeted to the view.
- Changed: dashboard favicons come from Chrome's local favicon cache
  (`_favicon` endpoint, new `favicon` permission in `manifest.json`) instead
  of re-fetching each tab's `favIconUrl`. Opening the dashboard makes no
  favicon requests and logs no console errors for unreachable hosts.
  `data:` icons still render directly.
- Fix: Spotlight `/merge` closing animation. Surviving tabs glide into the
  gaps left by closed ones (FLIP) instead of jumping.
- Docs: GitHub Pages `/merge` demo mirrors the Spotlight animation, and
  heading fixes on the site.
- Tests: `tests/open-dashboard-view.test.js` covers both `openDashboard` paths.

## 0.3.20

- New: Settings sidebar in the dashboard gains "Report a bug / feedback", which
  opens a pre-filled GitHub issue form, and "Star on GitHub", which opens the
  repo. The issue form is pre-filled only with the extension version and
  browser string. The extension makes no network calls for either link.
- Docs: README Privacy section explains the two links.
- Website: docs/ updated to reflect current features.

## 0.3.19

- Fix: Spotlight `/merge` "Close on merge" chips showed `[object Object]` and
  wrong counts because rules are now `{type, value, enabled}` objects. Chips
  now show the real pattern text and count matches for every rule type.
- Fix: the `/merge` color grid highlights exactly the tabs a merge will close
  (duplicates plus pattern matches) and lists them first.
- Fix: no more "Extension context invalidated" uncaught error after reloading
  the extension.
- Backend: `getDuplicateCount` also returns `closeIds`, computed by the shared
  `planMerge` helper in `background.js`.
- Dashboard: the URL rule editor for "Close on merge" and "Sensitive sites"
  supports Domain, Starts with, Contains, and Regex rules, with a per-rule
  match count (`countRuleMatches`). Regex rules are validated inline.
- Tests: `duplicates.test.js` and `sensitive.test.js` cover the new behavior.

## 0.3.18

- New: Spotlight `/order` command. Shows open tabs as a color herd and reorders
  each window's tabs by site color, then hostname, with a shuffle animation.
  Pinned tabs stay first; tabs never change windows. Backed by the new
  `orderTabs` message.
- Style: Spotlight search and command icons use the accent color; the
  sensitive-site command uses a new glyph.

## 0.3.17

- New: Spotlight's "Merge duplicates" command opens a `/merge` view instead of
  a confirm dialog. It shows open tabs as a grid, lists saved close-on-merge
  patterns (`mergeCloseUrls`) with the number of tabs each one matches, and
  runs the merge from the panel. Enter on the input saves a typed regex; Enter
  on an empty input runs the merge. Invalid regexes are rejected inline.
- Docs: GitHub Pages site in `docs/` (`index.html`, `site.css`, `site.js`) and
  README refresh.

## 0.3.16

- Fix: Spotlight arrow keys now work when a page modal, like a Jira ticket, is
  open. Spotlight traps keys in the window capture phase and keeps focus in its
  input, so the page no longer receives navigation keys while Spotlight is open.

## 0.3.15

- New: Sensitive tabs. A Project ("Mark as sensitive" in the sidebar or
  dashboard Project menu) or a URL pattern (Settings → Privacy and sharing →
  "Sensitive URLs", or Spotlight "Mark this site sensitive") makes tabs
  sensitive. They show a red favicon marker (`sensitiveMarkers`, on).
- New: Opt-in "Sensitive window" setting (`sensitiveWindow`, off). Sensitive
  tabs move, without reloading, into one dedicated window. Normal tabs that
  load a page there move back to the last-used other window.
- New: Share mode (Spotlight "Start Share mode", or a "Toggle Share mode"
  shortcut set at chrome://extensions/shortcuts). Puts a curtain tab in front
  of the sensitive window and minimizes it, keeps it minimized if refocused,
  shows a LIVE badge, and hides sensitive Projects/tabs from Spotlight,
  sidebar, dashboard, history and bookmark search.
- Change: Merge windows never merges into the sensitive window; sensitive tabs
  stay in it.

## 0.3.14

- Fix: Stats "Load time saved" list showed `~null` (and full-width bars) for
  tabs whose restore load was slower than their first load. Those tabs are now
  left out of the list.

## 0.3.13

- New: "Close on merge (URL patterns)" now also matches tabs Tabosaurus
  doesn't track, such as blank New Tab pages (`^chrome://newtab`) and other
  `chrome://` pages. The tab you're looking at (active tab of the focused
  window) is never closed.

## 0.3.12

- New: "Close on merge (URL patterns)" setting. One regex per line; "Merge
  duplicates" also closes live tabs and drops saved entries whose URL matches
  any pattern. Invalid patterns are ignored.
- Fix: Chrome slowed down with many tabs open. The on-page project pill
  (`page-indicator.js`, injected into every tab) listened to the full state in
  `chrome.storage.local`, so every background save (~every 400ms while
  browsing) pushed the entire state into every tab. It now reads a tiny
  payload from `chrome.storage.session`, written only when the active
  project, its name/color, or the pill setting changes.

## 0.3.11

- Fix: Current tab is now excluded from Spotlight's empty-query recent tabs
  list, preventing redundant context switching. It remains searchable when
  querying.

## 0.3.10

- New: Spotlight search now includes an optional "Numbered tab shortcuts"
  setting (Settings → Tabs & routing). When enabled, results show 1-5 number
  badges on rows, and you can press the number to jump directly to that result.
  Works with bare 1-5 when the search box is empty, or press Tab first to opt
  into numbering after typing a query. Skips the "Needs attention" section to
  keep numbering stable.
- Fix: lazy restore was counting the idle time before a user activated a
  background tab as load time. Now only the actual navigation time is recorded.

## 0.3.9

- New: Settings now include a "Keyboard shortcuts" card listing all
  extension commands and their keybindings, with a link to
  chrome://extensions/shortcuts to rebind any conflicts.
- Fix: when two tabs opened on the same URL simultaneously (e.g. in two
  windows), closing both could leave permanent duplicates in the saved
  history. Now they are merged into a single kept entry.
- Fix: "Merge Duplicates" was not detecting near-duplicate URLs that
  differed only by hash fragment or trailing slash (e.g. two Google Docs
  URLs with different `#heading=...` anchors). Now normalizes URLs for
  duplicate detection.
- Change: Spotlight search on Mac is now Command+Shift+K (was Ctrl+Shift+K)
  for better Mac convention alignment.

## 0.3.8

- Fix: the results list has a visible scrollbar, so scrolling it with the
  mouse wheel/trackpad moved the view without updating the keyboard
  selection index. A following ArrowUp/ArrowDown then moved relative to
  that stale index instead of what was on screen — most visible as
  pressing ArrowUp at the top of the (scrolled) list snapping the view back
  down to wherever selection had been left. Keyboard nav now re-anchors to
  a visible row before applying the move.

## 0.3.7

- Fix: Spotlight's row highlight was driven by both native CSS `:hover` and
  the keyboard-driven `.selected` state independently, so a mouse sitting
  still over a row could show a second, stuck highlight once arrow keys
  moved selection elsewhere (or, in the overlay, suppress the highlight
  entirely on the row under a non-moving cursor). Highlighting is now driven
  solely by `.selected`, fed by both mouse and keyboard, so there's exactly
  one highlighted row at all times.

## 0.3.6

- Fix: `chrome.tabs.onCreated` fires with `tab.url` still `""` for every
  organically opened tab (the destination lives in `pendingUrl` until
  navigation commits). The extension-page guard checked `tab.url` alone, so
  it mistook every new tab for a chrome-internal page and never started its
  load timer — meaning "Load time saved" on the Stats page could never
  populate, no matter how long the tool was used.

## 0.3.5

- New tabs opened from another tab (middle-click, "open in new tab") now
  inherit that tab's project instead of always following the routing
  setting — toggle via the `inheritOpenerProject` setting (on by default).
- Park a project — close just that project's open tabs (snapshotting their
  window layout like "Close safely") without touching other projects' tabs;
  `restoreProject` reopens them later.
- Spotlight matches each search word separately (`kafka jira` finds Jira tabs
  in the Kafka project).
- Spotlight ranks tabs from the project you're in first — a boost, not a
  filter (`spotlightProjectBoost`, on by default; not applied from Inbox).

## 0.3.4

- Spotlight: typing `/` now narrows results to commands only (merge duplicates,
  switch project, etc.), filtered as you type, with the closest match
  auto-selected so arrow keys + Enter run it without touching the mouse.

## 0.3.3

- Reopening a tab you'd already saved into a project now reattaches to that
  saved entry instead of creating a duplicate; stale duplicates left over
  from before this existed are absorbed automatically on the next tab sync.
- Google Calendar's day/week/month view URLs (which change the date every
  visit) now normalize to one entry per view instead of a new one each time.

## 0.3.2

- Group tabs by open frequency — new "Opens" grouping option, and an open-count
  column (`×N`) on every tab row, backed by the existing `urlStats` tracking.
- Click the version badge in the top bar to open the changelog modal.

## 0.3.1

- Fix: `restoreProject` rebuilt saved window layouts by loading every tab in
  the window at once (`chrome.windows.create({ url: [...] })`), ignoring the
  `lazyRestore` setting. All those tabs fully loaded before Chrome's Memory
  Saver ever got a chance to discard any of them, causing a RAM spike on
  project restore. Background tabs are now discarded immediately after
  creation (when `lazyRestore` is on, the default) so Chrome lazily reloads
  them on focus instead.

## 0.3.0

- Baseline — changelog starts here.
