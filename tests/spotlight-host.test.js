// Tests for spotlight/host.js (iframe toggle) plus static guards on overlay.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = p => fs.readFileSync(new URL('../spotlight/' + p, import.meta.url), 'utf8');
const hostSrc = read('host.js');

function makeEnv() {
  const log = { sent: 0, appended: [] };
  const listeners = [];
  let attached = null;
  const prev = { isConnected: true, focused: 0, focus() { this.focused++; } };
  const document = {
    activeElement: prev,
    getElementById: id => (attached && attached.id === id ? attached : null),
    createElement: () => {
      const h = {};
      return {
        style: { props: {}, setProperty(k, v, pr) { this.props[k] = [v, pr]; } },
        contentWindow: { focused: 0, focus() { this.focused++; } },
        focused: 0, focus() { this.focused++; },
        addEventListener(t, fn) { h[t] = fn; },
        fire(t) { h[t]?.(); },
        remove() { if (attached === this) attached = null; },
      };
    },
    documentElement: { appendChild(el) { attached = el; log.appended.push(el); } },
  };
  const window = {
    addEventListener: (t, fn) => listeners.push([t, fn]),
    removeEventListener: (t, fn) => { const i = listeners.findIndex(l => l[0] === t && l[1] === fn); if (i >= 0) listeners.splice(i, 1); },
  };
  const chrome = { runtime: { getURL: p => 'chrome-extension://test-id/' + p, sendMessage() { log.sent++; } } };
  const run = () => vm.runInNewContext(hostSrc, { document, window, chrome });
  return { run, log, listeners, prev, get frame() { return attached; } };
}

test('first run appends one frame.html iframe with important styles', () => {
  const e = makeEnv(); e.run();
  assert.equal(e.log.appended.length, 1);
  const f = e.frame;
  assert.equal(f.src, 'chrome-extension://test-id/spotlight/frame.html');
  assert.equal(f.id, '__tabosaurus_spotlight__');
  assert.deepEqual(f.style.props['backdrop-filter'], ['blur(6px)', 'important']);
  assert.deepEqual(f.style.props['color-scheme'], ['normal', 'important']);
  f.fire('load');
  assert.equal(f.focused, 1);
  assert.equal(f.contentWindow.focused, 1);
});

test('second run removes the iframe and its listener', () => {
  const e = makeEnv(); e.run(); e.run();
  assert.equal(e.frame, null);
  assert.equal(e.listeners.length, 0);
});

test('messages from other sources or of other types are ignored', () => {
  const e = makeEnv(); e.run();
  const fn = e.listeners[0][1];
  fn({ source: {}, data: { type: 'tabosaurus:close' } });
  fn({ source: e.frame.contentWindow, data: { type: 'other' } });
  fn({ source: e.frame.contentWindow, data: null });
  assert.ok(e.frame);
  assert.equal(e.listeners.length, 1);
});

test('close message from the frame removes it, drops the listener, restores focus', () => {
  const e = makeEnv(); e.run();
  e.listeners[0][1]({ source: e.frame.contentWindow, data: { type: 'tabosaurus:close' } });
  assert.equal(e.frame, null);
  assert.equal(e.listeners.length, 0);
  assert.equal(e.prev.focused, 1);
});

test('host.js sends no runtime messages', () => {
  const e = makeEnv(); e.run();
  e.listeners[0][1]({ source: e.frame.contentWindow, data: { type: 'tabosaurus:close' } });
  e.run(); e.run();
  assert.equal(e.log.sent, 0);
});

test('overlay.js: trapKeys checks isTrusted, no Google Fonts', () => {
  const src = read('overlay.js');
  const m = src.match(/const trapKeys = e => \{[\s\S]*?\n    \};/);
  assert.ok(m && m[0].includes('isTrusted'));
  assert.ok(!src.includes('fonts.googleapis.com'));
});
