#!/usr/bin/env node
/**
 * Start Tempo Watch with Windows (no window) — or remove it.
 *   node companion/install.mjs            install and start now
 *   node companion/install.mjs --uninstall stop and remove from startup (your records stay)
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ORIGINS, DEFAULT_PORT } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const appData = process.env.APPDATA;
if (process.platform !== 'win32' || !appData) {
  console.error('Tempo Watch は Windows 専用です。');
  process.exit(1);
}
const data = join(appData, 'TempoWatch');
const startup = join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
const vbs = join(startup, 'TempoWatch.vbs');
const pidFile = join(data, 'tempo-watch.pid');
const script = join(here, 'tempo-watch.mjs');

/** Ask a running Tempo Watch to quit (it saves the session being played first). */
async function stopRunning() {
  let port = DEFAULT_PORT;
  try {
    port = Number(JSON.parse(readFileSync(join(data, 'config.json'), 'utf8').replace(/^﻿/, '')).port) || DEFAULT_PORT;
  } catch {
    /* default port */
  }
  try {
    const res = await fetch(`http://127.0.0.1:${port}/_quit`, { method: 'POST', signal: AbortSignal.timeout(3000) });
    if (res.ok) {
      console.log('動いていた Tempo Watch を止めました。');
      await new Promise((r) => setTimeout(r, 500));
    }
  } catch {
    /* not running */
  }
  if (existsSync(pidFile)) unlinkSync(pidFile);
}

if (process.argv.includes('--uninstall')) {
  await stopRunning();
  if (existsSync(vbs)) unlinkSync(vbs);
  console.log('Tempo Watch をスタートアップから外しました。記録(' + data + ')は残しています。');
  process.exit(0);
}

mkdirSync(data, { recursive: true });
const cfg = join(data, 'config.json');
if (!existsSync(cfg)) {
  writeFileSync(
    cfg,
    JSON.stringify(
      {
        origins: DEFAULT_ORIGINS,
        extraDirs: [],
        extraExes: [],
        exclude: [],
        _help: 'extraDirs: ゲームが入っているフォルダ / extraExes: ゲームの exe 名(例 "minecraft.exe" や {"exe":"foo.exe","name":"Foo"}) / exclude: ゲームではない exe / origins: Tempo の URL',
      },
      null,
      2,
    ),
  );
}
// Windows Script Host runs node without a console window.
const q = (s) => s.replace(/"/g, '""');
writeFileSync(vbs, `CreateObject("WScript.Shell").Run """${q(process.execPath)}"" ""${q(script)}""", 0, False\r\n`);
await stopRunning();
spawn('wscript.exe', [vbs], { detached: true, stdio: 'ignore' }).unref();
console.log('Tempo Watch を入れて、起動しました(Windows の起動時にも自動で動きます)。');
console.log('設定ファイル: ' + cfg);
console.log('Tempo の設定「ペットとゲーム時間」で「PC のゲームを自動で検出する」をオンにしてください。');
