bump: patch

## Developer

- Release: versions and changelogs are now written by CI after merge to
  `main`, never by hand in a branch. Each PR adds a `changes/<branch>.md`
  fragment (format in `changes/README.md`). On merge,
  `.github/workflows/release.yml` runs `scripts/release.mjs`. The script bumps
  `manifest.json` and `package.json` (the highest pending `bump` wins), writes
  `CHANGELOG.md` and `dashboard/changelog-data.js`, and deletes the fragments.
  The workflow then commits `Release x.y.z`, tags `vx.y.z`, and publishes a
  GitHub Release with the Chrome Web Store zip attached.
- CI: `.github/workflows/pr.yml` runs `npm test` on every PR, validates
  fragments, and fails if a PR edits the version or adds no fragment. The
  `skip-release` label skips the last two checks.
- The `/release` skill now writes a fragment instead of bumping the version.
- Tests: `tests/release.test.js` runs the script against the real changelog
  files.
