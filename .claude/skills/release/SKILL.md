---
name: release
description: >
  Record a Tabosaurus change for release by adding a changes/*.md fragment.
  Versions and changelogs are written by CI after merge to main, never by hand.
  Use whenever the user says "release", "cut a release", "bump the version",
  "increment version", "ship 0.x.y", or "add to the changelog and commit".
  Defaults to a patch bump unless the user asks for minor/major.
---

# Release Skill

Run from the `tabosaurus/` repo root.

Releases are automatic. After a PR merges to `main`,
`.github/workflows/release.yml` runs `scripts/release.mjs`. It bumps
`manifest.json` and `package.json`, writes `CHANGELOG.md` and
`dashboard/changelog-data.js`, then commits, tags `vX.Y.Z`, and publishes a
GitHub Release with the store zip. **Never edit the version or either changelog
in a branch.** The PR check fails if you do.

Your job is to write the branch's fragment. Format and rules:
`changes/README.md`.

## Steps

1. Find what this branch changed: `git log --oneline main..HEAD` and
   `git diff main...HEAD --stat`. If the branch already has a fragment in
   `changes/`, update that one instead of adding a second.
2. Write `changes/<branch-name>.md`:
   - `bump:` is `patch` unless the user said `minor` or `major`.
   - `## Developer` holds bullets for `CHANGELOG.md`, in the same style as the
     existing entries.
   - `## User` holds plain-language sentences for the in-app changelog. Leave
     it out for internal-only changes.
3. Verify:
   ```bash
   node scripts/release.mjs --check
   npm test
   ```
4. Commit the fragment: `git add changes/<name>.md && git commit -m "Add release notes for <topic>"`.
   Do not push unless the user asks.

If the user wants a version number right now, explain that it is assigned at
merge time. The highest pending `bump` wins, so the result is predictable from
the current `main` version.

## Store zip

CI attaches `tabosaurus-<version>.zip` to each GitHub Release. To build one
locally from a commit, for example before CI existed:

```bash
mkdir -p release
git archive --format=zip -o release/tabosaurus-<version>.zip HEAD \
  manifest.json background.js page-indicator.js LICENSE \
  dashboard sidebar spotlight share icons fonts
```

The user uploads the zip to the Chrome Web Store dashboard. Never upload it
yourself.
