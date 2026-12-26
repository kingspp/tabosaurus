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

Run from the repo root with Python 3 (stdlib only):

```
python3 manage.py test                  # node --test
python3 manage.py check                 # version/changelog/ship-list consistency, then tests
python3 manage.py release --dry-run     # preview version, files, commit, tag, zip
python3 manage.py release [bump] -m "headline"   # bump: patch (default), minor, major, or X.Y.Z
python3 manage.py build [X.Y.Z]         # rebuild the store zip from its tag
```

Before releasing, write `## Unreleased` notes at the top of `CHANGELOG.md`
and a first `{ version: 'Unreleased', items: [...] }` entry in
`dashboard/changelog-data.js` (no date or tag lines). The script refuses to
run otherwise. A release needs a clean tree. It bumps `manifest.json` and
`package.json`, stamps both changelogs with today's date, moves
`tag: 'Latest'`, runs check and tests, then commits and creates an annotated
`vX.Y.Z` tag. If anything fails, it restores the files it edited.

The store zip is built with `git archive` from the tag, not the working tree,
so rebuilding gives byte-identical output and the same sha256. The script
never pushes. Upload `release/tabosaurus-X.Y.Z.zip` to the Chrome Web Store
yourself, and push only when you are ready.
