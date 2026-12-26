# AGENTS.md — orientation for AI agents working on Tabosaurus

This file is for any agent (Opus, Sonnet, Haiku, or other) picking up work on this project. Read it before you touch code. It assumes nothing about prior sessions.

## What this project is

**Tabosaurus** — a local-only Manifest V3 Chrome extension that actively manages open tabs around the concept of a **Project**. It is NOT a bookmark/session-archive tool. Full design rationale: `../arxiv/tab-manager-design-brief.md` (outside the repo; consult it before changing product behavior). Engineering map: [`docs/architecture.md`](docs/architecture.md) (plus `docs/message-api.md`, `docs/settings.md`, `docs/sensitive-tabs.md`). `README.md` is the user-facing launch page.

The real, active codebase is this **`tabosaurus/`** folder, which is the git repository root. (The project was formerly named **`yatm`** — "yet another tab manager" — so you'll still see that name in older git history and in `.history/`. It has been fully renamed to Tabosaurus, including the `chrome.storage` key.)

Who it's for: heavy multi-app days with many windows and hundreds of tabs, where the pain is context fragmentation, not raw tab count. Prioritize fast find, low-friction filing, and safe close-and-resume over archival features.

## The 60-second mental model

- `background.js` (service worker) is the **single source of truth**. It owns all state, persists it to `chrome.storage.local["tabosaurusState"]`, and exposes a message API. If you're changing behavior, you're almost always changing `background.js`.
- The three UI folders (`sidebar/`, `dashboard/`, `spotlight/`) are **thin clients**. They `getState`, render, listen for `chrome.storage.onChanged`, and send messages. They never write storage directly.
- The defining feature is the **history-vs-saved differentiator** in `background.js`: a closed Inbox tab is discarded as transient history unless the user signalled intent (filed into a project / pinned) or keeps reopening it (frequency ≥ `keepThreshold`, default 3). Don't regress this — `tests/lifecycle.test.js` guards it.
- Users own their data via **Export/Import JSON** (`exportData` / `importData` handlers, surfaced in the dashboard Settings → "Backup & Restore"). Import offers **replace** or **merge**. There is intentionally **no** automatic cross-version data migration — JSON backup is the supported path.
- **Merge windows** (`mergeWindows`, dashboard bulk bar) consolidates the windows spanned by the multi-selected tabs into one via `chrome.tabs.move`. It's selection-scoped and explicit — windows are layout, so the manager never reorganizes them on its own. Exception: with the opt-in `sensitiveWindow` setting, sensitive tabs are moved into a dedicated window and normal tabs that load a page there are moved back out; see `docs/sensitive-tabs.md`.

## Setup, run, test

There is **no build step** and **no runtime dependencies**. Vanilla JS only.

| Task | Command / steps |
|---|---|
| Run the extension | `chrome://extensions` → enable Developer mode → "Load unpacked" → select `tabosaurus/`. After edits, click reload (↻) on the card. |
| Run tests | `cd tabosaurus && npm test` (equivalently `node --test`). Requires Node 18+ (developed on Node 22). No `npm install` needed. |
| Run one test file | `node --test tests/lifecycle.test.js` |
| Run the PR checks locally | `python3 manage.py check` (fragment format, no version bump, consistency, tests). `python3 manage.py build X.Y.Z` rebuilds a release zip from its tag. See [`docs/development.md`](docs/development.md#releases). |

The `package.json` exists ONLY to (a) mark the folder as ES modules so the test harness can re-import `background.js` per test, and (b) provide `npm test`. Chrome ignores it. Do not add runtime dependencies.

## How the tests work (important)

The suite is a **zero-touch integration harness**: it installs an in-memory fake of the `chrome.*` API onto `globalThis`, imports the *real, unmodified* `background.js`, and drives it by sending real messages and firing real tab events — then asserts on resulting state and recorded side effects (which tabs got closed, which windows got created). There are no mocks of our own logic, so a passing test means the real handler behaves.

See `tests/README.md` for the harness API (`boot`, `send`, `getState`, `fire`, `entry`, `state`).

## Conventions

- **Plain ES syntax, no framework, no bundler.** Keep it that way. New UI = a plain HTML page + its own CSS/JS, or additions to an existing surface.
- **All state mutation goes through `background.js`.** A UI must never write `chrome.storage` directly — add a message handler instead.
- **New opinionated behavior ships behind a setting** in `DEFAULT_SETTINGS`, defaulting to the current behavior.
- **Privacy is a hard rule.** Never add code that sends tab URLs/titles/content off the machine. Never request page-content access beyond existing permissions without a very good reason. Read tab *metadata* only.
- **Defer to Chrome** for tab suspension (Memory Saver) and avoid native tab groups.
- **Theme everything** via the existing CSS variables; support light + dark.

## When you add or change a feature — add a test

This is expected, not optional:

1. If you add or modify a **message handler** in `background.js`, add/extend a test in the matching `tests/*.test.js` file (or create one). Assert both the resulting `state` (via `getState`) and any Chrome side effects (via `mock.calls`).
2. If you change **tab-lifecycle / keep-worthy / dedupe / migration** logic, the test is mandatory — these are the highest-risk areas.
3. Run `npm test` and confirm green before declaring done. If you fixed a bug, first add a test that fails on the old behavior, then fix it.
4. Sanity-check that your test isn't vacuous: it should fail if you temporarily break the code it covers.

Map of test files: `lifecycle` (tab create/close, keep-vs-discard, frequency), `duplicates` (dedupe), `projects` (CRUD + Inbox invariants), `tab-actions` (focus/close/bulk/remove), `sessions` (closeSafely + restore), `export-import` (JSON backup/restore, replace + merge), `migration-settings` (history-split migration, settings, load invariants), `sensitive` (sensitive flag, routing, merge), `share-mode` (curtain, minimize, focus guard, refusals).

## Repo layout

| Path | What lives there |
|---|---|
| `manifest.json`, `background.js`, `page-indicator.js` | Extension entry points. Chrome loads the repo root, so these stay at the top level. |
| `dashboard/`, `sidebar/`, `spotlight/`, `share/` | UI surfaces (thin clients). |
| `icons/`, `fonts/` | Bundled assets (no remote fonts; `tests/no-remote-fonts.test.js` guards it). |
| `tests/` | `node --test` harness and suites; `tests/perf/` holds benchmarks. |
| `docs/` | GitHub Pages site (`index.html`, `privacy.html`, `site.*`, `images/`; Pages serves `main:/docs`) plus the engineering docs (`*.md`). |
| `docs/specs/` | Dated design specs (`YYYY-MM-DD-<topic>-design.md`). |
| `store/` | Chrome Web Store listing copy and screenshots. Not shipped in the extension zip. |
| `.claude/skills/` | Project skills (e.g. `release`). Put new project skills here as `<name>/SKILL.md`, not as zipped `.skill` files. |
| `release/` | Web Store zips built by `manage.py build` (gitignored). |
| `changes/` | One release-note fragment per PR (`changes/README.md`). CI folds them into the version and changelogs after merge. |
| `scripts/release.mjs`, `.github/workflows/` | Post-merge release automation and PR checks. |
| `manage.py` | Local dev helper: tests, PR checks, zip rebuilds (Python 3 stdlib, dev-only). |
| `experiments/` | Local prototypes, not part of the extension. |

## Gotchas

- The service worker can be evicted; it lazy-loads state (`if (!state) await loadState()`) at the top of the message handler and event listeners early-return if state isn't loaded yet. Preserve that pattern.
- `normUrl` strips hash + trailing slash so URL variants count as one page — frequency and dedupe rely on it.
- `liveTabId === null` means "saved/closed"; non-null means "currently open." A huge amount of logic branches on this.
- Saves are debounced (`schedSave`, ~400ms) for high-frequency events but immediate (`commitSave`) for explicit user actions. Use the right one.
