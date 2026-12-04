/**
 * Tempo Watch — the pure part (DESIGN.md 3.6): reading Steam/Epic files, matching running
 * programs against game folders, and turning polls into sessions. No I/O here, so it is tested.
 */

export const DEFAULT_PORT = 47615;
export const DEFAULT_ORIGINS = ['http://localhost:5173', 'http://localhost:4173'];
/** Polls in a row needed to start or end a session (flicker guard). */
export const HITS_TO_START = 2;
export const MISSES_TO_END = 2;
/** A longer gap between polls means the PC slept: the session ended when it was last seen. */
export const SLEEP_GAP_MS = 60_000;
/** Closed sessions are kept this long. */
export const KEEP_MS = 30 * 24 * 60 * 60_000;

/**
 * Launchers and helpers that live in game folders but are not the game.
 * Compared with the lower-case file name without `.exe`.
 */
export const DEFAULT_EXCLUDE = [
  'steam', 'steamwebhelper', 'steamservice', 'steamerrorreporter', 'gameoverlayui', 'gameoverlayui64',
  'epicgameslauncher', 'epicwebhelper', 'epiconlineservices', 'epiconlineserviceshost', 'eosoverlayrenderer-win64-shipping',
  'galaxyclient', 'galaxyclient helper', 'gogaxyclient', 'gogalaxy',
  'unitycrashhandler64', 'unitycrashhandler32', 'crashreportclient', 'crashpad_handler', 'crashhandler',
  'easyanticheat', 'easyanticheat_eos', 'battleye', 'beservice', 'vc_redist.x64', 'vc_redist.x86', 'dxsetup', 'dotnetfx',
];

/** Minimal Valve KeyValues (VDF/ACF) reader: `"key" "value"` and `"key" { ... }`. Keys are lower-cased. */
export function parseVdf(text) {
  const root = {};
  const stack = [root];
  const re = /"((?:[^"\\]|\\.)*)"|([{}])/g;
  let pendingKey = null;
  let m;
  while ((m = re.exec(text))) {
    const cur = stack[stack.length - 1];
    if (m[2] === '{') {
      const obj = {};
      if (pendingKey != null) cur[pendingKey] = obj;
      stack.push(obj);
      pendingKey = null;
    } else if (m[2] === '}') {
      if (stack.length > 1) stack.pop();
      pendingKey = null;
    } else {
      const s = m[1].replace(/\\\\/g, '\\').replace(/\\"/g, '"');
      if (pendingKey == null) pendingKey = s.toLowerCase();
      else {
        cur[pendingKey] = s;
        pendingKey = null;
      }
    }
  }
  return root;
}

/** Steam library folders from libraryfolders.vdf (the main Steam folder included). */
export function steamLibraries(vdfText, steamPath) {
  const v = parseVdf(vdfText).libraryfolders ?? {};
  const out = new Set(steamPath ? [normDir(steamPath)] : []);
  for (const entry of Object.values(v)) {
    if (entry && typeof entry === 'object' && typeof entry.path === 'string') out.add(normDir(entry.path));
  }
  return [...out];
}

/** { appid, name, installdir } from an appmanifest_<id>.acf. */
export function readAcf(text) {
  const s = parseVdf(text).appstate ?? {};
  return { appid: String(s.appid ?? ''), name: String(s.name ?? ''), installdir: String(s.installdir ?? '') };
}

/** { dir, name } from an Epic launcher manifest (*.item, JSON). */
export function readEpicItem(text) {
  try {
    const j = JSON.parse(text);
    if (typeof j.InstallLocation !== 'string' || !j.InstallLocation) return null;
    return { dir: normDir(j.InstallLocation), name: String(j.DisplayName || j.AppName || '') };
  } catch {
    return null;
  }
}

/** Lower-case, backslashes, ending with one backslash: safe prefix comparisons on Windows. */
export function normDir(p) {
  return p.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase() + '\\';
}

export const baseName = (p) =>
  p
    .replace(/\//g, '\\')
    .split('\\')
    .pop()
    .replace(/\.exe$/i, '')
    .toLowerCase();

/**
 * Where games live.
 *  - `games`: one folder per game, with a known name (Epic, GOG, Steam with its manifest).
 *  - `parents`: folders whose sub-folders are games (Steam `common`, C:\XboxGames, folders the user added).
 */
export function buildRoots({ steamApps = [], steamLibs = [], epic = [], gog = [], extraDirs = [], xbox = [] }) {
  const games = [];
  const parents = [];
  for (const lib of steamLibs) parents.push(normDir(lib + 'steamapps\\common'));
  for (const a of steamApps) if (a.lib && a.installdir) games.push({ dir: normDir(a.lib + 'steamapps\\common\\' + a.installdir), name: a.name });
  for (const e of epic) if (e) games.push(e);
  for (const g of gog) if (g && g.dir) games.push({ dir: normDir(g.dir), name: g.name || '' });
  for (const d of [...xbox, ...extraDirs]) if (d) parents.push(normDir(d));
  return { games, parents };
}

const titleFromFolder = (f) => f.replace(/[_]+/g, ' ').trim();

/**
 * The game being played now, or null.
 * Steam's own "running game" wins; then a running program inside a game folder; then a program
 * the user listed by name (some games hide their path from a normal-rights process).
 */
export function detectGame({ steamAppId, steamNames = {}, procs = [], roots, extraExes = [], exclude = [] }) {
  const id = Number(steamAppId) || 0;
  if (id > 0) return { key: `steam:${id}`, name: steamNames[id] || `Steam ゲーム (${id})` };
  const skip = new Set([...DEFAULT_EXCLUDE, ...exclude.map((x) => baseName(x))]);
  const extras = new Map(extraExes.map((x) => [baseName(typeof x === 'string' ? x : x.exe), typeof x === 'string' ? '' : x.name || '']));
  for (const p of procs) {
    const name = (p.n || (p.p ? baseName(p.p) : '')).toLowerCase().replace(/\.exe$/, '');
    if (!name || skip.has(name)) continue;
    if (p.p) {
      const path = p.p.replace(/\//g, '\\').toLowerCase();
      const game = roots.games.find((g) => path.startsWith(g.dir));
      if (game) return { key: `dir:${game.dir}`, name: game.name || titleFromFolder(game.dir.split('\\').slice(-2, -1)[0]) };
      for (const parent of roots.parents) {
        if (!path.startsWith(parent)) continue;
        const folder = p.p.replace(/\//g, '\\').slice(parent.length).split('\\')[0];
        if (folder && path.length > parent.length + folder.length) return { key: `dir:${parent}${folder.toLowerCase()}`, name: titleFromFolder(folder) };
      }
    }
    if (extras.has(name)) return { key: `exe:${name}`, name: extras.get(name) || p.n || name };
  }
  return null;
}

/**
 * Turn polls into sessions. Pure: returns the next state and the sessions that ended.
 * A session starts when the same game is seen HITS_TO_START polls in a row (from the first sighting)
 * and ends when it is missed MISSES_TO_END times (at the last sighting). A long gap between polls
 * (sleep) ends it at the last sighting too.
 * state = { cand?: {key,name,first,hits}, cur?: {id,key,name,start,last,misses}, lastPoll? }
 */
export function step(state, seen, now) {
  const ended = [];
  let { cand, cur } = state;
  const close = (c) => ended.push({ id: c.id, name: c.name, start: c.start, end: c.last });

  // Slept: what was being played ended when last seen, and a single sighting before the sleep
  // must not join one after it (that would count the whole sleep).
  if (state.lastPoll != null && now - state.lastPoll > SLEEP_GAP_MS) {
    if (cur) close(cur);
    cur = undefined;
    cand = undefined;
  }

  if (cur) {
    if (seen && seen.key === cur.key) cur = { ...cur, last: now, misses: 0 };
    else {
      const misses = cur.misses + 1;
      if (misses >= MISSES_TO_END) {
        close(cur);
        cur = undefined;
      } else cur = { ...cur, misses };
    }
  }

  if (!cur && seen) {
    if (cand && cand.key === seen.key) cand = { ...cand, hits: cand.hits + 1, last: now };
    else cand = { key: seen.key, name: seen.name, first: now, last: now, hits: 1 };
    if (cand.hits >= HITS_TO_START) {
      cur = { id: `${cand.first.toString(36)}-${hash(cand.key)}`, key: cand.key, name: cand.name, start: cand.first, last: now, misses: 0 };
      cand = undefined;
    }
  } else if (!seen) cand = undefined;

  return { state: { cand, cur, lastPoll: now }, ended };
}

/** End the session being played now (quitting, uninstalling). */
export function flush(state) {
  if (!state.cur) return { state: { ...state, cur: undefined, cand: undefined }, ended: [] };
  const c = state.cur;
  return { state: { ...state, cur: undefined, cand: undefined }, ended: [{ id: c.id, name: c.name, start: c.start, end: c.last }] };
}

export function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/** CORS: only exact, listed origins may read. Returns the headers to send, or null to refuse. */
export function corsHeaders(origin, allowed, methods = 'GET, OPTIONS') {
  if (!origin) return {};
  if (!allowed.includes(origin)) return null;
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Private-Network': 'true',
    Vary: 'Origin',
  };
}
