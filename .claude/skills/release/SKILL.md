---
name: release
description: >
  Cut a Tabosaurus release: increment the version, add the release to both
  changelogs, run the tests, and commit. Use whenever the user says "release",
  "cut a release", "bump the version", "increment version", "ship 0.x.y", or
  "add to the changelog and commit". Defaults to a patch bump unless the user
  asks for minor/major or gives an explicit version.
---

# Release Skill

Run from the `tabosaurus/` repo root.

## Execution

This is a fully-specified mechanical checklist (fixed file edits, fixed
commands, no judgment calls) — do not run the steps below inline. Dispatch
them to the `Agent` tool with `subagent_type: "general-purpose"` and
`model: "haiku"`, passing this entire file's steps (1–7) as the agent's
prompt, plus the repo root path and anything the user said about the
version bump or changelog content. Run it in the foreground (the next
reply to the user depends on its result) and relay its Step 7 confirmation
line back verbatim.

If the agent reports a blocker it can't resolve on its own (failing tests,
an ambiguous version bump, something that looks like a secret in the diff),
surface that to the user rather than retrying automatically.

## Step 1 — Preconditions

```bash
git status --short
grep -n '"version"' manifest.json package.json
```

- Uncommitted work? A release commit should contain only release
  bookkeeping, so commit it first as its own commit (before touching
  version/changelog files) rather than asking — review `git status`/`git
  diff` for anything that looks like a secret or an accident (stray debug
  file, half-finished edit) and flag that instead of committing it blindly.
  Write a commit message describing what the change does, same as any
  other commit.
- If `manifest.json` and `package.json` disagree, `manifest.json` is the
  source of truth (it's what Chrome ships).

## Step 2 — Pick the new version

Current = `manifest.json` version. Bump **patch** by default (this project's
convention: feature releases have been patch bumps, e.g. 0.3.3 → 0.3.4).
Use minor/major or an explicit version only if the user said so.

## Step 3 — Gather what changed

```bash
git log --oneline <last-release-commit>..HEAD
```

The last release is the most recent commit touching `manifest.json`'s
version (`git log -L '/"version"/,+1:manifest.json' -1 --oneline`, or just
`git log --oneline -- manifest.json`). If `CHANGELOG.md` already has an
`## Unreleased` section, that is the primary source; use the log to check
nothing is missing.

## Step 4 — Update files

1. **`manifest.json`** and **`package.json`** — set `"version"` to the new
   version in both.
2. **`CHANGELOG.md`** — rename `## Unreleased` to `## <version>`, or add a new
   `## <version>` section at the top (below `# Changelog`). Developer-facing
   bullets wrapped at ~80 cols, matching the existing entries.
3. **`dashboard/changelog-data.js`** (in-app changelog) — add a new object at
   the top of `TABOSAURUS_CHANGELOG`:
   ```js
   {
     version: '<version>',
     date: '<Mon YYYY>',
     tag: 'Latest',
     items: [ '<user-facing sentence>', ... ],
   },
   ```
   Remove `tag: 'Latest'` from the previous entry (leave `'Initial release'`
   alone). Items are user-facing: plain language, name Settings toggles by
   their UI label, no internal identifiers.

## Step 5 — Verify

```bash
node -e "require('./dashboard/changelog-data.js'); const c=globalThis.TABOSAURUS_CHANGELOG; console.log(c[0].version, c.filter(e=>e.tag==='Latest').length)"
npm test
```

Expect `<version> 1` and all tests passing. Do not commit on failure.

## Step 6 — Commit

```bash
git add manifest.json package.json CHANGELOG.md dashboard/changelog-data.js
git commit -m "Release <version>: <short summary of headline changes>"
```

Do not push unless the user asks.

## Step 6b — Build the Chrome Web Store zip

```bash
mkdir -p release
git archive --format=zip -o release/tabosaurus-<version>.zip HEAD \
  manifest.json background.js page-indicator.js LICENSE \
  dashboard sidebar spotlight share icons fonts
unzip -l release/tabosaurus-<version>.zip | grep -c manifest.json
```

Expect `1`. Built from the commit, so uncommitted files and `.DS_Store`
never ship. `release/` is gitignored. The user uploads the zip at the Chrome
Web Store developer dashboard — never upload it yourself.

## Step 7 — Confirm

One line: new version, branch, commit hash, zip path, and that it was not
pushed.
