# Development

## Install & develop

See [`INSTALL.md`](../INSTALL.md). In short: `chrome://extensions` → Developer mode → Load unpacked → select this `tabosaurus/` folder. After editing code, click the reload (↻) icon on the extension card.

## Tests

Zero-dependency, runs on Node's built-in test runner:

```
cd tabosaurus
npm test          # or: node --test
```

The suite drives the **real** `background.js` against an in-memory fake of the Chrome API — no source changes, no mocks of our own logic. See [`tests/README.md`](../tests/README.md) for how it works and how to add tests. **Adding a test for any new message handler or state-mutating behavior is expected** (see [`AGENTS.md`](../AGENTS.md)).

## Releases

Releases are cut by CI, not locally. Each PR adds a `changes/<branch>.md`
fragment ([`changes/README.md`](../changes/README.md)); after merge to `main`,
`.github/workflows/release.yml` bumps the version, writes both changelogs,
tags `vX.Y.Z`, and publishes a GitHub Release with the store zip.

`manage.py` (Python 3, stdlib only, dev-only) is the local helper:

```
python3 manage.py test            # node --test
python3 manage.py check           # what the PR check runs, plus consistency, then tests
python3 manage.py build [X.Y.Z]   # rebuild release/tabosaurus-X.Y.Z.zip from tag vX.Y.Z
python3 manage.py selftest        # the script's own assumptions
```

`check` fails if the branch changes the version (CI owns it) or a fragment is
malformed, warns if there is no fragment, and checks that the manifest,
`package.json` and `CHANGELOG.md` agree and every file the manifest needs is in
the zip. `build` archives the tag with timestamps pinned to UTC, so its sha256
matches the zip on the GitHub Release. Upload zips to the Chrome Web Store
yourself.
