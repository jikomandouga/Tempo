/**
 * Start Tempo Watch with Windows (no window), or remove it (DESIGN.md 3.6). Shared by
 * `node companion/install.mjs` and TempoWatch.exe.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_ORIGINS, DEFAULT_PORT } from './lib.mjs';

export function paths() {
  const appData = process.env.APPDATA;
  if (process.platform !== 'win32' || !appData) throw new Error('Tempo Watch は Windows 専用です。');
  const data = join(appData, 'TempoWatch');
  const startup = join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
  return { data, cfg: join(data, 'config.json'), vbs: join(startup, 'TempoWatch.vbs'), pidFile: join(data, 'tempo-watch.pid') };
}

const readJson = (p) => {
  try {
    return JSON.parse(readFileSync(p, 'utf8').replace(/^﻿/, ''));
  } catch {
    return null;
  }
};

/** Ask a running Tempo Watch to quit (it saves the session being played first). */
export async function stopRunning() {
  const { cfg, pidFile } = paths();
  const port = Number(readJson(cfg)?.port) || DEFAULT_PORT;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/_quit`, { method: 'POST', signal: AbortSignal.timeout(3000) });
    if (res.ok) {
      console.log('動いていた Tempo Watch を止めました。');
      await new Promise((r) => setTimeout(r, 800));
    }
  } catch {
    /* not running */
  }
  if (existsSync(pidFile)) unlinkSync(pidFile);
}

/** The config with these Tempo addresses allowed (kept as they are when already there). */
export function withOrigins(config, add) {
  const origins = Array.isArray(config?.origins) ? [...config.origins] : [...DEFAULT_ORIGINS];
  for (const o of add) if (o && !origins.includes(o)) origins.push(o);
  return { ...config, origins };
}

/**
 * Write the config (allowing `origins` too), register `command` to start with Windows, and start it.
 * @param {{ command: string[], origins?: string[] }} o
 */
export async function install({ command, origins = [] }) {
  const { data, cfg, vbs } = paths();
  mkdirSync(data, { recursive: true });
  const base = readJson(cfg) ?? {
    extraDirs: [],
    extraExes: [],
    exclude: [],
    _help: 'extraDirs: ゲームが入っているフォルダ / extraExes: ゲームの exe 名(例 "minecraft.exe" や {"exe":"foo.exe","name":"Foo"}) / exclude: ゲームではない exe / origins: Tempo の URL',
  };
  writeFileSync(cfg, JSON.stringify(withOrigins(base, origins), null, 2));
  // Windows Script Host runs it without a console window.
  const q = (s) => `""${s.replace(/"/g, '""')}""`;
  writeFileSync(vbs, `CreateObject("WScript.Shell").Run "${command.map(q).join(' ')}", 0, False\r\n`);
  spawn('wscript.exe', [vbs], { detached: true, stdio: 'ignore' }).unref();
  return cfg;
}

/** Stop it and take it out of startup (the records stay). */
export async function uninstall() {
  const { data, vbs } = paths();
  await stopRunning();
  if (existsSync(vbs)) unlinkSync(vbs);
  return data;
}
