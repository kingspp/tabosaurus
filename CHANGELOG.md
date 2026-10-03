# Changelog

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
