# Tabosaurus – Install Guide

## Load in Chrome

1. Open `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select this `tabosaurus/` folder
5. Pin Tabosaurus to your toolbar (puzzle icon → pin)

## Moving to the Chrome Web Store version

A loaded-unpacked copy doesn't update itself, and the Web Store copy is a separate extension with its own storage. To keep your Projects:

1. In the unpacked copy: Dashboard → Settings → Backup & Restore → **Export JSON**
2. Install Tabosaurus from the Chrome Web Store
3. In the new copy: Dashboard → Settings → Backup & Restore → **Import JSON**
4. Remove the unpacked copy from `chrome://extensions`

The Web Store copy updates automatically.

## Usage

| Action | How |
|---|---|
| Open sidebar | Chrome's side panel button → Tabosaurus |
| Spotlight search | **Ctrl+Shift+K**, **⌘⇧K** on Mac (or click ⌕ in sidebar) |
| Open dashboard | Click the Tabosaurus toolbar icon, **Alt+Shift+D**, or Dashboard in the sidebar |
| New project | Click **+** in sidebar |
| Move tabs to a project | Dashboard → select rows → Move to project |
| Merge windows into one | Dashboard → select tabs from 2+ windows → Merge windows |
| Close everything safely | Dashboard bottom bar → ⏻ Close everything safely |
| Back up / restore data | Dashboard → Settings → Backup & Restore → Export / Import JSON |

## Permissions used
- `tabs` — read tab URLs/titles, open/close/focus tabs
- `storage` — save projects and tab state locally
- `sidePanel` — the always-on sidebar
- `commands` — keyboard shortcuts
- `windows` — window management for side-by-side and layout restore
- `history`, `bookmarks` — Spotlight searches your history and bookmarks
- `scripting`, `activeTab`, all-sites access — show Spotlight and the project pill on the page you're on

No data ever leaves your machine.
