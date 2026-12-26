// release.mjs — fold changes/*.md fragments into a release. Run by
// .github/workflows/release.yml after every merge to main; zero dependencies.
//
//   node scripts/release.mjs          apply: bump version, write both changelogs,
//                                     delete fragments, print the new version
//                                     (prints nothing if there are no fragments)
//   node scripts/release.mjs --check  validate fragments only (PR check)
//
// Fragment format: see changes/README.md.

import { readFileSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BUMPS = ['patch', 'minor', 'major'];

export function parseFragment(name, text) {
  const bump = text.match(/^bump:\s*(\S+)\s*$/m)?.[1];
  if (!BUMPS.includes(bump)) throw new Error(`${name}: needs a "bump: patch|minor|major" line`);
  const section = (title) =>
    text.match(new RegExp(`^## ${title}\\s*$([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'))?.[1].trim() ?? '';
  const developer = section('Developer');
  if (!developer) throw new Error(`${name}: needs a non-empty "## Developer" section`);
  // One user-facing item per "- " bullet; wrapped continuation lines are joined.
  const user = section('User')
    .split(/^- /m).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return { bump, developer, user };
}

export function bumpVersion(version, bump) {
  const [major, minor, patch] = version.split('.').map(Number);
  if (bump === 'major') return `${major + 1}.0.0`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

const quote = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

// Pure: takes file contents, returns new file contents. No fs access.
export function applyRelease({ manifest, pkg, changelog, data }, fragments, date) {
  const parsed = fragments.map(({ name, text }) => parseFragment(name, text));
  const current = JSON.parse(manifest).version; // manifest.json is the source of truth
  const bump = BUMPS[Math.max(...parsed.map((p) => BUMPS.indexOf(p.bump)))];
  const version = bumpVersion(current, bump);
  const setVersion = (text) => text.replace(/("version":\s*")[^"]+"/, `$1${version}"`);

  const header = '# Changelog\n\n';
  if (!changelog.startsWith(header)) throw new Error('CHANGELOG.md must start with "# Changelog"');
  const devNotes = parsed.map((p) => p.developer).join('\n');
  changelog = `${header}## ${version}\n\n${devNotes}\n\n${changelog.slice(header.length)}`;

  const items = parsed.flatMap((p) => p.user);
  if (items.length) {
    const marker = 'root.TABOSAURUS_CHANGELOG = [\n';
    if (!data.includes(marker)) throw new Error(`changelog-data.js: "${marker.trim()}" not found`);
    const entry = [
      '    {',
      `      version: '${version}',`,
      `      date: '${date}',`,
      "      tag: 'Latest',",
      '      items: [',
      ...items.map((i) => `        ${quote(i)},`),
      '      ],',
      '    },',
      '',
    ].join('\n');
    data = data.replace(/\n\s*tag: 'Latest',/, '').replace(marker, marker + entry);
  }

  return { version, files: { manifest: setVersion(manifest), pkg: setVersion(pkg), changelog, data } };
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const dir = join(root, 'changes');
  const names = readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort();
  const fragments = names.map((name) => ({ name, text: readFileSync(join(dir, name), 'utf8') }));

  if (process.argv.includes('--check')) {
    fragments.forEach(({ name, text }) => parseFragment(name, text));
    console.log(`${fragments.length} fragment(s) OK`);
    return;
  }
  if (!fragments.length) return;

  const paths = {
    manifest: join(root, 'manifest.json'),
    pkg: join(root, 'package.json'),
    changelog: join(root, 'CHANGELOG.md'),
    data: join(root, 'dashboard/changelog-data.js'),
  };
  const input = Object.fromEntries(Object.entries(paths).map(([k, p]) => [k, readFileSync(p, 'utf8')]));
  const date = new Date().toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const { version, files } = applyRelease(input, fragments, date);
  for (const [k, p] of Object.entries(paths)) writeFileSync(p, files[k]);
  names.forEach((name) => unlinkSync(join(dir, name)));
  console.log(version);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (e) { console.error(e.message); process.exit(1); }
}
