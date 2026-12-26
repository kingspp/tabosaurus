// no-remote-fonts.test.js — guards that no shipped page or stylesheet loads
// Geist from Google Fonts. Fonts are bundled in fonts/ so the extension never
// contacts Google (local-only / privacy rule).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP_DIRS = new Set(['docs', 'tests', 'node_modules', '.git', '.claude', '.history', 'experiments']);
const EXTS = new Set(['.html', '.js', '.css']);
const BANNED = ['fonts.googleapis.com', 'fonts.gstatic.com'];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(full, out);
    } else if (EXTS.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

test('no html, js or css file references Google Fonts', () => {
  const offenders = walk(ROOT).filter((file) => {
    const text = fs.readFileSync(file, 'utf8');
    return BANNED.some((s) => text.includes(s));
  });
  assert.equal(
    offenders.length,
    0,
    `files still reference Google Fonts:\n${offenders.map((f) => '  ' + path.relative(ROOT, f)).join('\n')}`,
  );
});
