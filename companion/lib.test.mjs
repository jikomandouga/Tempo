import { describe, expect, it } from 'vitest';
import { buildRoots, corsHeaders, detectGame, flush, normDir, parseVdf, readAcf, readEpicItem, steamLibraries, step } from './lib.mjs';

const VDF = `"libraryfolders"
{
	"0"
	{
		"path"		"C:\\\\Program Files (x86)\\\\Steam"
		"apps" { "570" "123" }
	}
	"1"
	{
		"path"		"D:\\\\SteamLibrary"
	}
}`;

const ACF = `"AppState"
{
	"appid"		"570"
	"name"		"Dota 2"
	"installdir"		"dota 2 beta"
}`;

describe('Steam and Epic files', () => {
  it('reads library folders and app manifests', () => {
    expect(parseVdf('"a" { "B" "c \\"q\\"" }')).toEqual({ a: { b: 'c "q"' } });
    expect(steamLibraries(VDF, 'c:/program files (x86)/steam')).toEqual(['c:\\program files (x86)\\steam\\', 'd:\\steamlibrary\\']);
    expect(readAcf(ACF)).toEqual({ appid: '570', name: 'Dota 2', installdir: 'dota 2 beta' });
    expect(readEpicItem(JSON.stringify({ InstallLocation: 'C:\\Epic\\Fortnite', DisplayName: 'Fortnite' }))).toEqual({ dir: 'c:\\epic\\fortnite\\', name: 'Fortnite' });
    expect(readEpicItem('not json')).toBeNull();
  });
});

describe('detectGame', () => {
  const roots = buildRoots({
    steamLibs: ['d:\\steamlibrary\\'],
    steamApps: [{ lib: 'd:\\steamlibrary\\', installdir: 'Hades', name: 'Hades' }],
    epic: [{ dir: normDir('C:\\Epic\\Fortnite'), name: 'Fortnite' }],
    gog: [{ dir: 'E:\\GOG\\Witcher 3', name: 'The Witcher 3' }],
    xbox: ['C:\\XboxGames'],
    extraDirs: ['F:\\Games'],
  });
  const p = (path) => ({ n: path.split('\\').pop().replace('.exe', ''), p: path });

  it("Steam's running game wins, named from its manifest", () => {
    expect(detectGame({ steamAppId: 570, steamNames: { 570: 'Dota 2' }, procs: [p('C:\\Epic\\Fortnite\\f.exe')], roots })).toEqual({ key: 'steam:570', name: 'Dota 2' });
    expect(detectGame({ steamAppId: 0, procs: [], roots })).toBeNull();
  });

  it('a program inside a game folder is that game; launchers and helpers are not', () => {
    expect(detectGame({ procs: [p('C:\\Epic\\Fortnite\\Bin\\FortniteClient.exe')], roots })?.name).toBe('Fortnite');
    expect(detectGame({ procs: [p('E:\\GOG\\Witcher 3\\bin\\witcher3.exe')], roots })?.name).toBe('The Witcher 3');
    expect(detectGame({ procs: [p('D:\\SteamLibrary\\steamapps\\common\\Hades\\x64\\Hades.exe')], roots })?.name).toBe('Hades');
    expect(detectGame({ procs: [p('D:\\SteamLibrary\\steamapps\\common\\Other_Game\\game.exe')], roots })?.name).toBe('Other Game');
    expect(detectGame({ procs: [p('F:\\Games\\Celeste\\Celeste.exe')], roots })?.name).toBe('Celeste');
    expect(detectGame({ procs: [p('D:\\SteamLibrary\\steamapps\\common\\Hades\\UnityCrashHandler64.exe')], roots })).toBeNull();
    expect(detectGame({ procs: [p('F:\\Games\\Celeste\\Celeste.exe')], roots, exclude: ['celeste.exe'] })).toBeNull();
    expect(detectGame({ procs: [p('F:\\Games\\readme.exe')], roots })).toBeNull(); // the parent itself is not a game
    expect(detectGame({ procs: [p('C:\\Program Files\\Notepad++\\notepad++.exe')], roots })).toBeNull();
  });

  it('listed programs count even when their path is hidden', () => {
    expect(detectGame({ procs: [{ n: 'Valorant', p: '' }], roots, extraExes: [{ exe: 'valorant.exe', name: 'VALORANT' }] })).toEqual({ key: 'exe:valorant', name: 'VALORANT' });
    expect(detectGame({ procs: [{ n: 'minecraft', p: '' }], roots, extraExes: ['Minecraft.exe'] })?.key).toBe('exe:minecraft');
  });
});

describe('sessions from polls', () => {
  const g = { key: 'steam:1', name: 'G' };
  const run = (polls) => {
    let s = {};
    const ended = [];
    for (const [seen, t] of polls) {
      const r = step(s, seen, t);
      s = r.state;
      ended.push(...r.ended);
    }
    return { s, ended };
  };

  it('starts at the first of two sightings and ends at the last sighting', () => {
    const { s, ended } = run([[g, 0], [g, 5000], [g, 10000], [null, 15000], [null, 20000]]);
    expect(s.cur).toBeUndefined();
    expect(ended).toEqual([{ id: expect.any(String), name: 'G', start: 0, end: 10000 }]);
  });

  it('ignores one-poll blips, both ways', () => {
    expect(run([[g, 0], [null, 5000], [g, 10000]]).s.cur).toBeUndefined();
    const { s, ended } = run([[g, 0], [g, 5000], [null, 10000], [g, 15000]]);
    expect(ended).toEqual([]);
    expect(s.cur?.start).toBe(0);
  });

  it('a long gap (sleep) ends the session when it was last seen', () => {
    const { s, ended } = run([[g, 0], [g, 5000], [g, 8 * 3600_000]]);
    expect(ended).toEqual([{ id: expect.any(String), name: 'G', start: 0, end: 5000 }]);
    expect(s.cur).toBeUndefined();
    // One sighting before sleeping and one after: a new start after waking, not the whole night.
    const night = run([[g, 0], [g, 8 * 3600_000], [g, 8 * 3600_000 + 5000]]);
    expect(night.s.cur?.start).toBe(8 * 3600_000);
  });

  it('switching games ends one and starts the other; flush ends the current one', () => {
    const h = { key: 'steam:2', name: 'H' };
    const { s, ended } = run([[g, 0], [g, 5000], [h, 10000], [h, 15000], [h, 20000]]);
    expect(ended.map((e) => [e.name, e.end])).toEqual([['G', 5000]]);
    expect(s.cur?.name).toBe('H');
    expect(flush(s).ended.map((e) => e.name)).toEqual(['H']);
  });
});

describe('corsHeaders', () => {
  it('answers only listed origins, exactly', () => {
    const ok = ['http://localhost:5173'];
    expect(corsHeaders('http://localhost:5173', ok)?.['Access-Control-Allow-Origin']).toBe('http://localhost:5173');
    expect(corsHeaders('http://localhost:5173', ok)?.['Access-Control-Allow-Private-Network']).toBe('true');
    expect(corsHeaders('http://localhost:51730', ok)).toBeNull();
    expect(corsHeaders('https://evil.example', ok)).toBeNull();
    expect(corsHeaders(undefined, ok)).toEqual({});
  });
});
