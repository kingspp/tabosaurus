# Sensitive tabs and Share mode

For screen sharing. A tab is **sensitive** if its Project is marked sensitive (sidebar or dashboard Project menu, "Mark as sensitive") or its URL matches a `sensitiveUrls` pattern (Spotlight `/` → "Mark this site sensitive", or Settings → Privacy and sharing). Sensitive tabs get a red favicon (`sensitiveMarkers`, on by default).
- With the opt-in `sensitiveWindow` setting, sensitive tabs are moved, without reloading, into one dedicated Tabosaurus window. A normal tab that loads a page in that window moves to your last-used other window, and you go with it; a blank new tab stays until you type a URL. A tab you drag by hand stays put until it navigates or the next sweep.
- **Share mode** (Spotlight "Start Share mode", or the `toggle-share-mode` command) minimizes that window behind a curtain tab, shows a LIVE badge, and hides sensitive entries in the Tabosaurus UIs. It also refuses to focus, open, or restore sensitive tabs. The command has no default key; set one at `chrome://extensions/shortcuts`.
- Known limits: a page navigated to a sensitive URL in the work window paints briefly before it is moved. A minimized window can appear in macOS App Exposé, so set "Minimize windows into application icon" and turn off notifications while sharing. UIs still receive full state in extension memory (nothing sensitive is drawn). Chrome's own UI (omnibox, History menu) is not hidden.
- Tests: `tests/sensitive.test.js`, `tests/share-mode.test.js`.

Design spec: [`superpowers/specs/2026-12-23-sensitive-tabs-share-mode-design.md`](superpowers/specs/2026-12-23-sensitive-tabs-share-mode-design.md).
