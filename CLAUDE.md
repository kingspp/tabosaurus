# CLAUDE.md

Project-specific guidance for Claude working in this repo. Read [`AGENTS.md`](AGENTS.md) for the full orientation — this file is the short version plus the non-negotiables.

## What this is

**Tabosaurus** — a local-only, dependency-free Manifest V3 Chrome extension that actively manages tabs around **Projects**. The shipping code is this `tabosaurus/` folder. Product rationale: `../tab-manager-design-brief.md`. Architecture: [`docs/architecture.md`](docs/architecture.md) (`README.md` is the user-facing launch page).

## Build / run / test

- No build step, no runtime dependencies, vanilla JS.
- Load in Chrome: `chrome://extensions` → Developer mode → Load unpacked → `tabosaurus/`; reload (↻) after edits.
- Test: `cd tabosaurus && npm test` (= `node --test`, Node 18+, no install needed).
- Check before a PR: `python3 manage.py check` (runs the PR checks and tests locally; see docs/development.md).

## Non-negotiables

1. **All state mutation goes through `background.js`** and its message API. UIs (`sidebar/`, `dashboard/`, `spotlight/`) read state and send messages; they never write `chrome.storage` directly.
2. **Local-only / privacy.** Never send tab URLs, titles, or content off the machine. Read tab metadata only. No new network calls, no cloud sync, no analytics.
3. **No runtime dependencies and no build tooling.** Keep it plain ES + CSS + HTML. The lone `package.json` is for the test runner only.
4. **Don't regress the history-vs-saved differentiator** (`isKeepWorthy` / `recordOpen` / `onRemoved` in `background.js`). Closed Inbox tabs are discarded unless the user signalled intent or reopens them often (frequency ≥ `keepThreshold`). `tests/lifecycle.test.js` guards this.
5. **New opinionated behavior ships behind a `DEFAULT_SETTINGS` flag**, defaulting to current behavior.
6. **Defer to Chrome** for tab suspension (Memory Saver); don't use native tab groups.
7. **Never bump the version or edit the changelogs in a branch.** Add a `changes/<branch>.md` fragment (format in [`changes/README.md`](changes/README.md)). CI releases after merge to `main`.

## Always add a test for new/changed behavior

If you add or change a message handler or any state-mutating logic in `background.js`, add or extend a test under `tests/` and run `npm test` until green. The harness drives the real `background.js` against a fake Chrome API — see [`tests/README.md`](tests/README.md). When fixing a bug, write the failing test first. Make sure the test would actually fail if the code were broken.

## Where things go

See the repo layout table in [`AGENTS.md`](AGENTS.md#repo-layout). Project skills live in `.claude/skills/<name>/SKILL.md`; design specs in `docs/specs/`.
