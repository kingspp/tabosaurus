# MEMORY suggestions

These are **proposed** auto-memory entries — facts worth persisting across future sessions so any agent starts oriented. They are suggestions, not the live memory. (The live memory already holds: *user tooling preferences* — local-only/free/open-source, active tools not archives, no Chrome tab groups; and *Tabosaurus history-vs-saved* — the URL open-frequency differentiator.) Tell me and I'll commit any of these to memory.

Most architecture facts deliberately live in `README.md` / `AGENTS.md` instead of memory, because they're derivable from the code and memory shouldn't duplicate the repo. The entries below are the things that are *not* obvious from a fresh read of the code.

## Suggested `project` memories

- **Tabosaurus is the active project; `yatm/` is its root.** The product name is "Tabosaurus"; `yatm` ("yet another tab manager") is the internal folder/codebase name. The top-level `popup.*` files are a superseded "Quick Tab Manager" prototype.
  - *Why:* avoids an agent reviving or editing the dead prototype.
  - *How to apply:* do all work in `yatm/`; treat root `popup.*`, root `manifest.json`, root `README.md`, and `yatm_v1.0.zip` as legacy (deletion recommended, pending owner confirmation).

- **No build system and no runtime dependencies — by deliberate constraint.** Vanilla JS extension; the only `package.json` exists for the Node test runner.
  - *Why:* matches the owner's local-only/free/no-subscriptions preference; keeps the privacy story simple.
  - *How to apply:* never introduce bundlers, frameworks, or npm runtime deps; never add network calls.

- **Testing approach is a zero-touch integration harness over the real `background.js`.** Chosen on 2026-06-12 over refactoring source into a `lib/` for unit tests.
  - *Why:* the owner wanted regression protection without changing source; the harness fakes `chrome.*` and drives the real service worker.
  - *How to apply:* add tests under `yatm/tests/` using `chrome-mock.js` + `fixtures.js`; run `npm test`; expect a test for every new state-mutating behavior.

## Suggested `reference` memories

- **Design rationale and locked decisions live in `tab-manager-design-brief.md`** (repo root). Engineering map is `yatm/README.md`; agent orientation is `yatm/AGENTS.md`.
  - *How to apply:* consult the brief before changing product behavior (goals, non-goals, resolved decisions like Inbox-first routing and "Chrome handles suspension").

## Suggested `user` memory (confirm before saving)

- **Prathyush's tab workload context:** heavy multi-app days (Databricks, Kafka UI, GitHub, AWS, ChatGPT, Google/MS suites) with many windows and hundreds of tabs; the pain point is context fragmentation, not raw tab count.
  - *Why:* explains why "Projects spanning apps" and "close everything safely / restore intact" are the core flows.
  - *How to apply:* prioritize fast find, low-friction filing, and safe resume over archival features.
