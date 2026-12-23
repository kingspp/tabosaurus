# Tabosaurus

> Your tabs grew into something prehistoric. Find any tab in one keystroke, organize tabs into Projects, and prune the rest. 100% local: no account, no sync, no server.

**[Website](https://kingspp.github.io/tabosaurus/)** · **[Install](#install)** · **[Changelog](CHANGELOG.md)** · **[Docs](docs/architecture.md)**

![Tabosaurus Spotlight: one search over open tabs, saved tabs, history, and bookmarks](docs/images/landing-hero.png)

Tabosaurus is a free, open-source Chrome extension that manages the tabs you actually have open. The unit of organization is a **Project**, an initiative like "Kafka migration" that spans a notebook, a pull request, a cloud console, and a doc. It isn't a bookmark manager or a session archive: tabs you keep returning to are saved, and one-off browsing is discarded.

## Features

### Spotlight: find any tab in keystrokes

Press **Ctrl+Shift+K** (**⌘⇧K** on Mac) on any page. One search covers open tabs, saved tabs, Chrome history, and bookmarks, with open tabs first. Enter jumps to the tab you already have open instead of opening a duplicate.

- Each word matches separately: `kafka jira` finds Jira tabs in your Kafka project.
- Tabs from the project you're in rank first.
- Type `/` for commands: merge duplicates, switch project, start Share mode, and more.
- Optional numbered jumps: press 1–5 to open a result.

![Spotlight design](docs/images/design-spotlight.png)

### The sidebar: your projects beside every page

Open Chrome's side panel and pick Tabosaurus to keep a project list beside every page. Projects are named and colored, and a "Working in" banner shows where new tabs land. New tabs go to the active project, and a tab opened from a link joins its opener's project. Click a project to see its tabs, jump to or close one, open them all, or open them side by side. Right-click a project to rename, recolor, park, delete, or mark it sensitive.

![Sidebar design, in dark and light themes](docs/images/design-rail.png)

### The dashboard: cleanup at scale

Review the Inbox, multi-select to move or close tabs, merge duplicates (including near-duplicates that differ only by `#anchor` or a trailing slash), and merge windows. Group tabs by name, kind, domain, date, window, or how often you open them.

- **Park a project:** close only that project's tabs, keeping its window layout.
- **Close everything safely:** snapshot every window, close all tabs, and reopen them intact later.
- Restores are light on memory: background tabs stay unloaded until you click them.
- **Backup & restore:** export everything to JSON, then import it to replace or merge.

![Dashboard design](docs/images/design-dashboard.png)

### Stats: see what it saves you

The Stats page compares how many tabs you'd have open without Tabosaurus with how many are actually open. It also estimates the memory that frees (about 80 MB per closed tab), how many duplicates have been merged, tabs added per day, week, or month, and how much load time restores saved.

![Stats page from real use: 1014 tabs tracked, 18 actually open, about 77.8 GB freed, 3420 duplicates merged](docs/images/stats.png)

### Share your screen without the scramble

Mark a Project or a site as sensitive and its tabs get a red favicon. Turn on the optional Sensitive window to keep them in their own window. Before a call, start **Share mode**: that window is minimized behind a curtain tab, the toolbar icon shows a LIVE badge, and sensitive tabs disappear from Spotlight, the sidebar, the dashboard, and history and bookmark search.

![Share mode](docs/images/landing-share.png)

### And the small things

![More features](docs/images/landing-more.png)

The defaults are opinionated, and most of them are toggles in Settings. See the [settings reference](docs/settings.md).

## Install

Tabosaurus isn't on the Chrome Web Store yet. To load it from source:

1. Download or clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the repository folder.
4. Pin Tabosaurus to the toolbar (puzzle icon → pin). Clicking the icon opens the dashboard. For the sidebar, open Chrome's side panel and choose Tabosaurus.

More detail: [`INSTALL.md`](INSTALL.md).

## Keyboard shortcuts

| Action | Windows / Linux | Mac |
|---|---|---|
| Open Spotlight | Ctrl+Shift+K | ⌘⇧K |
| Open dashboard | Alt+Shift+D | ⌥⇧D |
| Next / previous project | Alt+Shift+. / Alt+Shift+, | ⌥⇧. / ⌥⇧, |
| Toggle Share mode | not set | not set |

Change any of these at `chrome://extensions/shortcuts`.

## Privacy

Tab URLs, titles, and content never leave your machine. Everything is stored in `chrome.storage.local`. There's no server, no account, no cloud sync, and no analytics.

Tabosaurus asks for these permissions: `tabs` and `windows` (read and arrange tabs), `storage` (local state), `sidePanel` (the sidebar), `commands` (shortcuts), `history` and `bookmarks` (Spotlight search), and `scripting`, `activeTab`, and access to all sites (to show Spotlight and the project pill on the page you're on).

## Documentation

- [Architecture](docs/architecture.md): constraints, components, and the data model
- [Message API](docs/message-api.md): every background command, and the backup format
- [Settings](docs/settings.md): every `DEFAULT_SETTINGS` flag
- [Sensitive tabs and Share mode](docs/sensitive-tabs.md): how it works and its known limits
- [Development](docs/development.md): loading the extension and running the tests
- [`AGENTS.md`](AGENTS.md): orientation for contributors and coding agents

## License

[MIT](LICENSE)
