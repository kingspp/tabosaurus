/**
 * spotlight-scroll.test.js
 *
 * Regression tests for reanchorSelToView() in overlay.js / spotlight.js.
 *
 * Bug: the results list has a visible scrollbar, so the user can scroll it
 * with the mouse wheel/trackpad without touching selIdx. ArrowUp/ArrowDown
 * then moved relative to that stale selIdx, which could point to a row far
 * outside the view the user was just scrolled to — e.g. scroll the wheel
 * back up to the top while selIdx is still parked near the bottom, then
 * press ArrowUp: instead of stepping up from what's visible, the list
 * jumped back down to wherever the stale selection was.
 *
 * overlay.js/spotlight.js are DOM-heavy and can't be imported directly in
 * Node without jsdom, so — same approach as spotlight-mouse.test.js — this
 * replicates the exact reanchorSelToView() algorithm from both files and
 * tests it against fake rows with configurable geometry.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

// ---------------------------------------------------------------------------
// Minimal simulation: fake rows laid out vertically, a fake scroll wrap with
// a visible window, and the reanchorSelToView() logic copied verbatim from
// overlay.js/spotlight.js (both identical, modulo root.querySelectorAll vs
// document.querySelectorAll).
// ---------------------------------------------------------------------------

const ROW_HEIGHT = 40;

function makeList(rowCount, { viewTop = 0, viewHeight = 200 } = {}) {
  let selIdx = 0;
  let wrapTop = viewTop;

  const rows = Array.from({ length: rowCount }, (_, i) => ({
    getBoundingClientRect() {
      return { top: i * ROW_HEIGHT, bottom: (i + 1) * ROW_HEIGHT };
    },
  }));

  function navRows() { return rows; }

  function wrap() {
    return { getBoundingClientRect: () => ({ top: wrapTop, bottom: wrapTop + viewHeight }) };
  }

  // ── Copied from overlay.js / spotlight.js ──────────────────────────────
  function reanchorSelToView() {
    const w = wrap();
    const sel = navRows()[selIdx];
    if (!w || !sel) return;
    const wrapRect = w.getBoundingClientRect();
    const selRect = sel.getBoundingClientRect();
    if (selRect.bottom > wrapRect.top && selRect.top < wrapRect.bottom) return; // already visible
    const visibleIdx = navRows().findIndex(row => {
      const r = row.getBoundingClientRect();
      return r.bottom > wrapRect.top && r.top < wrapRect.bottom;
    });
    if (visibleIdx !== -1) selIdx = visibleIdx;
  }

  return {
    get selIdx() { return selIdx; },
    set selIdx(v) { selIdx = v; },
    scrollTo(top) { wrapTop = top; },
    reanchorSelToView,
    arrowUp() { reanchorSelToView(); selIdx = Math.max(selIdx - 1, 0); },
    arrowDown() { reanchorSelToView(); selIdx = Math.min(selIdx + 1, rows.length - 1); },
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test('reanchor is a no-op when the selected row is already visible', () => {
  const list = makeList(20, { viewTop: 0, viewHeight: 200 }); // rows 0-4 visible
  list.selIdx = 2;
  list.reanchorSelToView();
  assert.equal(list.selIdx, 2);
});

test('bug repro: wheel-scrolled to top while selection was stale near the bottom — ArrowUp must select from the top, not jump back to the stale row', () => {
  const list = makeList(20, { viewTop: 0, viewHeight: 200 }); // rows 0-4 visible
  list.selIdx = 14; // selection left behind near the bottom by earlier keyboard nav
  list.scrollTo(0); // user scrolls the wheel/trackpad back to the top, selIdx untouched

  list.arrowUp();

  // Row 14 is nowhere near the top; a correct "up" from the top of the list
  // must land within the currently visible rows (0-4), not at row 13.
  assert.ok(list.selIdx <= 4, `expected selection to land within the visible top rows, got ${list.selIdx}`);
});

test('bug repro: wheel-scrolled to bottom while selection was stale near the top — ArrowDown must select from the bottom, not jump back to the stale row', () => {
  const rowCount = 20;
  const list = makeList(rowCount, { viewTop: (rowCount - 5) * ROW_HEIGHT, viewHeight: 200 });
  list.selIdx = 1; // selection left behind near the top
  list.scrollTo((rowCount - 5) * ROW_HEIGHT); // scrolled to the bottom, selIdx untouched

  list.arrowDown();

  assert.ok(list.selIdx >= rowCount - 5, `expected selection to land within the visible bottom rows, got ${list.selIdx}`);
});

test('normal case unaffected: consecutive ArrowUp/ArrowDown without manual scrolling moves by exactly one', () => {
  const list = makeList(20, { viewTop: 0, viewHeight: 200 }); // rows 0-4 fully visible
  list.selIdx = 2;
  list.arrowDown();
  assert.equal(list.selIdx, 3);
  list.arrowUp();
  assert.equal(list.selIdx, 2);
});

test('ArrowUp still clamps at the first row', () => {
  const list = makeList(20, { viewTop: 0, viewHeight: 200 });
  list.selIdx = 0;
  list.arrowUp();
  assert.equal(list.selIdx, 0);
});
