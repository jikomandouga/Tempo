/**
 * Tempo Watch itself (DESIGN.md 3.6), shared by `node companion/tempo-watch.mjs` and TempoWatch.exe.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import {
  buildRoots, corsHeaders, DEFAULT_ORIGINS, DEFAULT_PORT, detectGame, flush, KEEP_MS, readAcf, readEpicItem, steamLibraries, step,
} from './lib.mjs';

/**
 * Start watching and answering Tempo.
 * @param {string[]} args command-line options (see tempo-watch.mjs)
 * @param {string} ps1 path of watch.ps1
 * @param {string[]} [alsoAllow] Tempo addresses allowed besides config.json's (TempoWatch.exe: where it came from)
 */
export function runWatch(args, ps1, alsoAllow = []) {
  const opt = (name) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const FAKE = args.includes('--fake');
  const DATA = opt('data-dir') ?? join(process.env.APPDATA ?? '.', 'TempoWatch');
  mkdirSync(DATA, { recursive: true });
  const JOURNAL = join(DATA, 'sessions.jsonl');
  const PIDFILE = join(DATA, 'tempo-watch.pid');

  const readJson = (p, d) => {
    try {
      return JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
    } catch {
      return d;
    }
  };
  const config = { origins: DEFAULT_ORIGINS, extraDirs: [], extraExes: [], exclude: [], ...readJson(join(DATA, 'config.json'), {}) };
  const origins = [...(opt('origins')?.split(',') ?? config.origins), ...alsoAllow.filter(Boolean)];
  const port = Number(opt('port') ?? config.port ?? DEFAULT_PORT);

  const log = (...a) => console.log(new Date().toISOString(), ...a);

  // ---------- Journal ----------
  function readJournal() {
    if (!existsSync(JOURNAL)) return [];
    return readFileSync(JOURNAL, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter((s) => s && typeof s.id === 'string' && Number.isFinite(s.start) && Number.isFinite(s.end));
  }
  function pruneJournal() {
    const keep = readJournal().filter((s) => s.end > Date.now() - KEEP_MS);
    writeFileSync(JOURNAL, keep.map((s) => JSON.stringify(s) + '\n').join(''));
  }
  function record(ended) {
    for (const s of ended) {
      if (s.end <= s.start) continue;
      appendFileSync(JOURNAL, JSON.stringify(s) + '\n');
      log('ended', s.name, Math.round((s.end - s.start) / 60000), 'min');
    }
  }

  // ---------- Detection ----------
  let state = {};
  let roots = { games: [], parents: [] };
  let steamNames = {};

  function scanEnv(env) {
    const steamPath = env.steamPath || '';
    let libs = [];
    const steamApps = [];
    steamNames = {};
    if (steamPath) {
      const vdf = join(steamPath, 'steamapps', 'libraryfolders.vdf');
      libs = existsSync(vdf) ? steamLibraries(readFileSync(vdf, 'utf8'), steamPath) : steamLibraries('', steamPath);
      for (const lib of libs) {
        const dir = join(lib, 'steamapps');
        let files = [];
        try {
          files = readdirSync(dir).filter((f) => /^appmanifest_\d+\.acf$/i.test(f));
        } catch {
          continue;
        }
        for (const f of files) {
          const a = readAcf(readFileSync(join(dir, f), 'utf8'));
          if (!a.appid) continue;
          steamNames[a.appid] = a.name;
          steamApps.push({ ...a, lib });
        }
      }
    }
    const epicDir = join(process.env.ProgramData ?? 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
    let epic = [];
    try {
      epic = readdirSync(epicDir)
        .filter((f) => f.endsWith('.item'))
        .map((f) => readEpicItem(readFileSync(join(epicDir, f), 'utf8')));
    } catch {
      /* no Epic */
    }
    const extraDirs = config.extraDirs ?? [];
    roots = buildRoots({ steamApps, steamLibs: libs, epic, gog: env.gog ?? [], xbox: env.xbox ?? [], extraDirs });
    log(`game folders: ${roots.games.length} games, ${roots.parents.length} parent folders`);
  }

  function onTick(tick) {
    const seen = detectGame({ steamAppId: tick.steam, steamNames, procs: tick.procs ?? [], roots, extraExes: config.extraExes ?? [], exclude: config.exclude ?? [] });
    const before = state.cur?.id;
    const r = step(state, seen, Date.now());
    state = r.state;
    record(r.ended);
    if (state.cur && state.cur.id !== before) log('playing', state.cur.name);
  }

  let child = null;
  let backoff = 2000;
  function startHelper() {
    child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ps1], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let buf = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim().replace(/^\uFEFF/, '');
        buf = buf.slice(i + 1);
        if (!line) continue;
        try {
          const m = JSON.parse(line);
          if (m.t === 'env') scanEnv(m);
          else if (m.t === 'tick') {
            onTick(m);
            backoff = 2000;
          }
        } catch {
          /* a broken line: skip */
        }
      }
    });
    child.on('exit', () => {
      if (stopping) return;
      log(`helper stopped; restarting in ${backoff / 1000}s`);
      setTimeout(startHelper, backoff);
      backoff = Math.min(backoff * 2, 5 * 60_000);
    });
  }

  // ---------- HTTP ----------
  const send = (res, code, body, headers = {}) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(body == null ? undefined : JSON.stringify(body));
  };

  const server = createServer((req, res) => {
    const cors = corsHeaders(req.headers.origin, origins, FAKE ? 'GET, POST, OPTIONS' : 'GET, OPTIONS');
    if (cors === null) return send(res, 403, { error: 'origin not allowed' });
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      return res.end();
    }
    if (req.method === 'GET' && url.pathname === '/status') {
      const c = state.cur;
      return send(res, 200, { app: 'tempo-watch', version: 1, playing: c ? { id: c.id, name: c.name, start: c.start } : null }, cors);
    }
    if (req.method === 'GET' && url.pathname === '/sessions') {
      const since = Number(url.searchParams.get('since') ?? 0) || 0;
      return send(res, 200, { sessions: readJournal().filter((s) => s.end >= since) }, cors);
    }
    // Quit, saving the session being played (uninstall). Browsers always send an Origin on POST,
    // so no web page can stop it; only programs on this PC can.
    if (req.method === 'POST' && url.pathname === '/_quit' && !req.headers.origin) {
      send(res, 200, { ok: true });
      setTimeout(stop, 50);
      return;
    }
    if (FAKE && req.method === 'POST' && url.pathname === '/_fake') {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        const m = readJsonText(body);
        // { playing: {id,name,start} | null } and/or { ended: [{id,name,start,end}] }
        if ('playing' in m) {
          const p = m.playing;
          state = p ? { cur: { id: p.id, key: p.id, name: p.name, start: p.start, last: p.start, misses: 0 } } : {};
        }
        if (Array.isArray(m.ended)) record(m.ended);
        send(res, 200, { ok: true }, cors);
      });
      return;
    }
    send(res, 404, { error: 'not found' }, cors);
  });
  const readJsonText = (t) => {
    try {
      return JSON.parse(t) ?? {};
    } catch {
      return {};
    }
  };

  let stopping = false;
  function stop() {
    if (stopping) return;
    stopping = true;
    if (!FAKE) record(flush(state).ended);
    child?.kill();
    try {
      if (readFileSync(PIDFILE, 'utf8').trim() === String(process.pid)) unlinkSync(PIDFILE);
    } catch {
      /* already gone */
    }
    server.close();
    process.exit(0);
  }
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.on('SIGBREAK', stop);

  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      log(`port ${port} is in use: Tempo Watch is probably already running. Exiting.`);
      process.exit(0);
    }
    throw e;
  });
  server.listen(port, '127.0.0.1', () => {
    writeFileSync(PIDFILE, String(process.pid));
    pruneJournal();
    log(`Tempo Watch on http://127.0.0.1:${port}${FAKE ? ' (fake)' : ''}; allowed: ${origins.join(', ')}`);
    if (!FAKE) startHelper();
  });
}
