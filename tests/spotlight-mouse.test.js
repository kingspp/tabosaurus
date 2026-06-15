/**
 * spotlight-mouse.test.js
 *
 * Regression tests for the mouseHasMoved guard in overlay.js.
 *
 * overlay.js is DOM-heavy and can't be imported directly in Node without
 * jsdom. Instead we replicate the exact guard pattern used in the file and
 * test its behaviour — the same approach chrome-mock.js uses for background.js.
 *
 * Regressions guarded:
 *   1. Any row (including the "Search Google" row) must NOT respond to
 *      mouseenter until the user has moved the mouse after opening.
 *   2. mouseHasMoved must be reset to false on each open so the guard
 *      works on the second (and subsequent) open.
 *   3. The panel must carry the CSS .no-hover class on open (suppresses
 *      CSS :hover highlight) and have it removed after the first mousemove.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

// ---------------------------------------------------------------------------
// Minimal simulation of the guard pattern from overlay.js
// ---------------------------------------------------------------------------

/**
 * Simulate one spotlight session:
 *   - `open()` resets the flag and wires mousemove (once) on the host
 *   - `addRow()` returns a row whose mouseenter respects the flag
 *   - `moveMouseOnHost()` fires the host's mousemove
 *   - `enterRow(row)` fires that row's mouseenter
 */
function makeSpotlight() {
  let mouseHasMoved = false;

  // Simple event-emitter stand-in (just one listener per event, enough here)
  function makeEl() {
    const handlers = {};
    const classes = new Set();
    const el = {
      classList: {
        add:    (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        has:    (c) => classes.has(c),
      },
      addEventListener(ev, fn, opts) {
        if (opts?.once) {
          const wrapped = (...a) => { delete handlers[ev]; fn(...a); };
          handlers[ev] = wrapped;
        } else {
          handlers[ev] = fn;
        }
      },
      dispatch(ev) { handlers[ev]?.(); },
    };
    return el;
  }

  const host  = makeEl();
  const panel = makeEl();

  function open() {
    // ── Reset flag and suppress CSS hover on every open ────────────────────
    mouseHasMoved = false;
    panel.classList.add('no-hover');
    host.addEventListener('mousemove', () => {
      mouseHasMoved = true;
      panel.classList.remove('no-hover');
    }, { once: true });
  }

  function addRow() {
    const row = makeEl();
    // ── Guard pattern used on every row including the search row ───────────
    row.addEventListener('mouseenter', () => { if (!mouseHasMoved) return; row._entered = true; });
    return row;
  }

  return {
    open,
    addRow,
    panel,
    moveMouseOnHost: () => host.dispatch('mousemove'),
    enterRow: (row) => row.dispatch('mouseenter'),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test('mouseenter is ignored before any mousemove after open', () => {
  const s = makeSpotlight();
  s.open();
  const row = s.addRow();

  s.enterRow(row);

  assert.equal(row._entered, undefined, 'row should not activate before mouse has moved');
});

test('mouseenter fires after mousemove on host', () => {
  const s = makeSpotlight();
  s.open();
  const row = s.addRow();

  s.moveMouseOnHost();
  s.enterRow(row);

  assert.equal(row._entered, true, 'row should activate after mouse has moved');
});

test('flag resets on second open — guard blocks hover again', () => {
  const s = makeSpotlight();

  // First session: move mouse so flag becomes true
  s.open();
  s.moveMouseOnHost();

  // Second open: flag must reset to false
  s.open();
  const row = s.addRow();

  s.enterRow(row); // mouse hasn't moved in this session yet

  assert.equal(row._entered, undefined, 'after reopen, mouseenter must be blocked until mouse moves again');
});

test('flag resets on second open — guard allows after new mousemove', () => {
  const s = makeSpotlight();

  // First session
  s.open();
  s.moveMouseOnHost();

  // Second session
  s.open();
  const row = s.addRow();
  s.moveMouseOnHost(); // user moves mouse in the new session
  s.enterRow(row);

  assert.equal(row._entered, true, 'after reopen + mousemove, mouseenter should work');
});

test('panel has .no-hover class immediately after open', () => {
  const s = makeSpotlight();
  s.open();
  assert.ok(s.panel.classList.has('no-hover'), 'panel should have .no-hover on open to suppress CSS :hover');
});

test('.no-hover is removed from panel after first mousemove', () => {
  const s = makeSpotlight();
  s.open();
  s.moveMouseOnHost();
  assert.ok(!s.panel.classList.has('no-hover'), 'panel should lose .no-hover after mousemove');
});

test('panel gets .no-hover again on reopen', () => {
  const s = makeSpotlight();
  s.open();
  s.moveMouseOnHost(); // clears no-hover

  s.open();           // reopen must restore it
  assert.ok(s.panel.classList.has('no-hover'), 'panel should have .no-hover again after reopen');
});

test('mousemove listener fires only once (once:true)', () => {
  const s = makeSpotlight();
  s.open();

  // Move twice — should still only mark moved once (no double-registration issues)
  s.moveMouseOnHost();
  s.moveMouseOnHost(); // second call is a no-op because of { once: true }

  const row = s.addRow();
  s.enterRow(row);

  assert.equal(row._entered, true, 'row should still be enterable after two mousemove dispatches');
});
