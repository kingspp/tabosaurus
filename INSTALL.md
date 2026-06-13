# YATM – Install Guide

## Load in Chrome

1. Open `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select this `yatm/` folder
5. Pin YATM to your toolbar (puzzle icon → pin)

## Usage

| Action | How |
|---|---|
| Open sidebar | Click the YATM toolbar icon |
| Spotlight search | **Ctrl+Shift+K** (or click ⌕ in sidebar) |
| Open dashboard | **Ctrl+Shift+D** (or click Dashboard in sidebar) |
| New project | Click **+** in sidebar |
| Move tabs to a project | Dashboard → select rows → Move to project |
| Close everything safely | Dashboard bottom bar → ⏻ Close everything safely |

## Permissions used
- `tabs` — read tab URLs/titles, open/close/focus tabs
- `storage` — save projects and tab state locally
- `sidePanel` — the always-on sidebar
- `commands` — keyboard shortcuts
- `windows` — window management for side-by-side and layout restore

No data ever leaves your machine.
