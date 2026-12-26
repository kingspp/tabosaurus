---
name: release
description: >
  Cut a Tabosaurus release with manage.py: write Unreleased notes, run the
  deterministic release script, report the zip. Use whenever the user says
  "release", "cut a release", "bump the version", "increment version",
  "ship 0.x.y", or "add to the changelog and commit". Defaults to a patch bump
  unless the user asks for minor/major or gives an explicit version.
---

# Release Skill

Run from the `tabosaurus/` repo root. `manage.py` does the mechanical work;
this skill writes the notes and drives it.

## Step 1: Clean tree

```bash
git status --short
```

Uncommitted changes? Commit them first as their own commit. Flag anything
that looks like a secret or an accident instead of committing it.

## Step 2: Write the release notes

Find what changed since the last release (fallback if no tag:
`git log --oneline -- manifest.json`):

```bash
git log --oneline $(git describe --tags --abbrev=0)..HEAD
```

1. **`CHANGELOG.md`**: add or extend `## Unreleased` at the top (below
   `# Changelog`). Developer-facing bullets wrapped at ~80 cols, matching the
   existing entries.
2. **`dashboard/changelog-data.js`**: add or extend the first entry
   `{ version: 'Unreleased', items: [ ... ] }`. Items are user-facing plain
   sentences; name Settings toggles by their UI label; no internal
   identifiers. No `date:` or `tag:` lines; the script adds them.
3. Commit the notes.

## Step 3: Dry run, then release

```bash
python3 manage.py release --dry-run [bump]
python3 manage.py release [bump] -m "<short headline summary>"
```

Patch is the default; use `minor`, `major`, or `X.Y.Z` only if asked. The
script needs a clean tree and the Unreleased sections, then bumps versions,
stamps changelogs, runs check and tests, commits, tags `vX.Y.Z`, and builds
`release/tabosaurus-X.Y.Z.zip` from the tag. It never pushes.

## Step 4: On failure

Surface the error to the user verbatim. It restores the files it touched.
Do not hand-edit version files around it, and do not retry automatically.

## Step 5: Confirm

One line: new version, branch, commit hash, tag, zip path and sha256, and
that it was not pushed. The user uploads the zip at the Chrome Web Store
dashboard. Never upload it yourself, and never push.
