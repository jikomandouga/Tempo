#!/usr/bin/env node
/**
 * Build TempoWatch.exe (exe.mjs) as a Node single executable application, on Windows (CI does this
 * for GitHub Pages). On another OS it builds a binary for that OS, only for testing.
 *   TEMPO_ORIGIN=https://you.github.io node companion/build-exe.mjs [out-dir]
 * TEMPO_ORIGIN is the Tempo address the exe allows on install (optional).
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(process.argv[2] ?? join(here, '..', 'dist-exe'));
const work = join(out, 'work');
rmSync(out, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

const origin = (process.env.TEMPO_ORIGIN ?? '').trim().replace(/\/+$/, '').toLowerCase();
if (origin && !/^https?:\/\/[^/]+$/.test(origin)) throw new Error(`TEMPO_ORIGIN must be an origin like https://you.github.io (got ${origin})`);

const bundle = join(work, 'tempo-watch.cjs');
await build({
  entryPoints: [join(here, 'exe.mjs')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outfile: bundle,
  define: { __TEMPO_ORIGIN__: JSON.stringify(origin) },
  logLevel: 'warning',
});

const blob = join(work, 'sea-prep.blob');
writeFileSync(
  join(work, 'sea-config.json'),
  JSON.stringify({ main: bundle, output: blob, disableExperimentalSEAWarning: true, useCodeCache: false, assets: { 'watch.ps1': join(here, 'watch.ps1') } }),
);
execFileSync(process.execPath, ['--experimental-sea-config', join(work, 'sea-config.json')], { stdio: 'inherit' });

const win = process.platform === 'win32';
const exe = join(out, win ? 'TempoWatch.exe' : 'tempo-watch');
copyFileSync(process.execPath, exe);
if (process.platform === 'darwin') execFileSync('codesign', ['--remove-signature', exe]);
const postject = join(here, '..', 'node_modules', 'postject', 'dist', 'cli.js');
execFileSync(
  process.execPath,
  [postject, exe, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2', ...(process.platform === 'darwin' ? ['--macho-segment-name', 'NODE_SEA'] : [])],
  { stdio: 'inherit' },
);
rmSync(work, { recursive: true, force: true });
console.log(`built ${exe}${origin ? ` (allows ${origin})` : ''}`);
