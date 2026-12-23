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
