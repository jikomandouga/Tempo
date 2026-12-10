#!/usr/bin/env node
/**
 * Tempo Watch (DESIGN.md 3.6): notices when a PC game is running and tells Tempo, on this PC only.
 *  - Watches Steam's "running game" and programs started from game folders (Steam, Epic, GOG, Xbox,
 *    folders you add), through watch.ps1.
 *  - Keeps finished sessions in %APPDATA%\TempoWatch\sessions.jsonl (30 days), so play while Tempo
 *    was closed still counts.
 *  - Answers on http://127.0.0.1:47615 — only to the Tempo addresses in config.json.
 *
 * Options: --port N, --data-dir DIR, --origins a,b, --fake (no detection; POST /_fake drives it, for tests).
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runWatch } from './watch-core.mjs';

runWatch(process.argv.slice(2), join(dirname(fileURLToPath(import.meta.url)), 'watch.ps1'));
