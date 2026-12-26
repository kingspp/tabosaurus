# Change fragments

Don't edit the version or the changelogs in a PR. Add one file here instead,
named after your branch (e.g. `changes/fix-favicon-cache.md`). Unique names
mean PRs never conflict.

After the PR merges to `main`, `.github/workflows/release.yml` runs
`scripts/release.mjs`. The script:

- bumps the version in `manifest.json` and `package.json` (the highest `bump`
  of all pending fragments wins)
- adds the Developer notes to `CHANGELOG.md`
- adds the User notes to the in-app changelog (`dashboard/changelog-data.js`)
- deletes the fragments

Then the workflow commits `Release x.y.z`, tags `vx.y.z`, and creates a GitHub
Release with the Chrome Web Store zip attached. You still upload the zip to the
store by hand.

## Format

```markdown
bump: patch

## Developer

- Developer-facing bullets, wrapped at ~80 cols, same style as CHANGELOG.md.
  Name messages, settings flags, and tests.

## User

- One plain-language sentence per bullet for the in-app changelog. Name
  Settings toggles by their UI label. No internal identifiers.
```

- `bump` is `patch`, `minor` or `major`. The project convention is `patch`
  for features.
- `## User` is optional. Leave it out for internal changes (CI, tests,
  refactors), and no in-app entry is added.
- Check locally with `node scripts/release.mjs --check`.
- A PR that needs no release (docs only) can skip the fragment with the
  `skip-release` label.
