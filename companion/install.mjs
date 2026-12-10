#!/usr/bin/env node
/**
 * Start Tempo Watch with Windows (no window) — or remove it. (Without Node.js: TempoWatch.exe, see exe.mjs.)
 *   node companion/install.mjs            install and start now
 *   node companion/install.mjs --uninstall stop and remove from startup (your records stay)
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { install, paths, stopRunning, uninstall } from './install-core.mjs';

try {
  paths();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

if (process.argv.includes('--uninstall')) {
  const data = await uninstall();
  console.log('Tempo Watch をスタートアップから外しました。記録(' + data + ')は残しています。');
  process.exit(0);
}

await stopRunning();
const cfg = await install({ command: [process.execPath, join(dirname(fileURLToPath(import.meta.url)), 'tempo-watch.mjs')] });
console.log('Tempo Watch を入れて、起動しました(Windows の起動時にも自動で動きます)。');
console.log('設定ファイル: ' + cfg);
console.log('Tempo の設定「ペットとゲーム時間」で「PC のゲームを自動で検出する」をオンにしてください。');
