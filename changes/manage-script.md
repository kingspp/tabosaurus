bump: patch

## Developer

- Tooling: `manage.py` (Python 3, stdlib only, dev-only). `check` runs the PR
  checks locally (fragment format via `scripts/release.mjs --check`, no version
  bump in the branch, warns on a missing fragment), checks that the manifest,
  `package.json` and `CHANGELOG.md` agree and that every manifest-referenced
  file is in the store zip, then runs the tests. `build X.Y.Z` rebuilds the
  store zip from tag `vX.Y.Z` with UTC timestamps, byte-identical to the zip
  on the GitHub Release. The release skill uses both.
