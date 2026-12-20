#!/usr/bin/env node
// Builds the store packages: dist/rainbowxd-<version>-chrome.zip and -firefox.zip.
// The extension itself needs no build step; this only copies files and trims the manifest
// for each browser. Needs the `zip` command.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });

for (const browser of ['chrome', 'firefox']) {
  const dir = join(dist, browser);
  mkdirSync(dir, { recursive: true });
  for (const item of ['src', '_locales', 'icons', 'LICENSE']) cpSync(join(root, item), join(dir, item), { recursive: true });
  const m = structuredClone(manifest);
  if (browser === 'chrome') {
    delete m.background.scripts;
    delete m.browser_specific_settings;
  } else {
    delete m.background.service_worker;
  }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(m, null, 2) + '\n');
  const zip = join(dist, `rainbowxd-${manifest.version}-${browser}.zip`);
  execFileSync('zip', ['-r', '-q', '-X', zip, '.'], { cwd: dir });
  console.log(zip);
}
