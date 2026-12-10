/**
 * TempoWatch.exe (DESIGN.md 3.6): Tempo Watch as one Windows program, no Node.js needed. Built by
 * build-exe.mjs (Node's single executable application) and served next to Tempo.
 *   double-click            put itself in %LOCALAPPDATA%\Programs\TempoWatch, start with Windows, start now
 *   TempoWatch.exe --uninstall   stop and remove from startup (your records stay)
 *   TempoWatch.exe --run [...]   Tempo Watch itself (what startup runs; same options as tempo-watch.mjs)
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getAsset } from 'node:sea';
import { install, paths, stopRunning, uninstall } from './install-core.mjs';
import { runWatch } from './watch-core.mjs';

/* global __TEMPO_ORIGIN__ */
/** The address of the Tempo this copy was downloaded from (set at build time), allowed on install. */
const ORIGIN = typeof __TEMPO_ORIGIN__ === 'string' ? __TEMPO_ORIGIN__ : '';

// In a single executable, argv[1] repeats the program's own path.
const args = process.argv.slice(2);

/** Keep the console window open until Enter (or 20 s), so a double-click shows what happened. */
function pauseThenExit(code) {
  console.log('\n(Enter キーを押すと閉じます)');
  const done = () => process.exit(code);
  setTimeout(done, 20_000);
  process.stdin.once('data', done);
  process.stdin.once('end', done);
  process.stdin.resume();
}

async function setup() {
  const { data } = paths();
  const dir = join(process.env.LOCALAPPDATA ?? data, 'Programs', 'TempoWatch');
  const exe = join(dir, 'TempoWatch.exe');
  await stopRunning();
  if (resolve(process.execPath).toLowerCase() !== resolve(exe).toLowerCase()) {
    mkdirSync(dir, { recursive: true });
    copyFileSync(process.execPath, exe);
  }
  const cfg = await install({ command: [exe, '--run'], origins: ORIGIN ? [ORIGIN] : [] });
  console.log('✓ Tempo Watch を入れて、起動しました。');
  console.log('  これからは Windows の起動時にも、画面に出ずに自動で動きます。');
  console.log('  Tempo の画面に戻ると「Tempo Watch とつながっています」と出ます。');
  console.log('  ブラウザが「ローカルネットワークへのアクセス」を聞いてきたら、許可してください。');
  console.log('\n  ダウンロードした TempoWatch.exe は消してかまいません。');
  console.log('  設定ファイル: ' + cfg);
  console.log('  外すとき: ' + exe + ' --uninstall');
}

// A single executable runs CommonJS: no top-level await.
void (async () => {
  try {
    if (args[0] === '--run') {
      const rest = args.slice(1);
      const i = rest.indexOf('--data-dir');
      const dir = i >= 0 ? rest[i + 1] : join(process.env.APPDATA ?? '.', 'TempoWatch');
      mkdirSync(dir, { recursive: true });
      const ps1 = join(dir, 'watch.ps1');
      writeFileSync(ps1, getAsset('watch.ps1', 'utf8'));
      runWatch(rest, ps1, [ORIGIN]);
    } else if (args.includes('--uninstall')) {
      const data = await uninstall();
      console.log('Tempo Watch を止めて、スタートアップから外しました。記録(' + data + ')は残しています。');
      pauseThenExit(0);
    } else {
      await setup();
      pauseThenExit(0);
    }
  } catch (e) {
    console.error('うまくいきませんでした: ' + (e instanceof Error ? e.message : String(e)));
    pauseThenExit(1);
  }
})();
