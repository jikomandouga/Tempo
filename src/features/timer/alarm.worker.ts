/**
 * Background watchdog. Main-thread timers are throttled in hidden tabs, but a
 * dedicated worker keeps polling, so endAt is noticed within ~250ms.
 * It only reports "due"; the main thread decides (atomically) whether to ring.
 * A due timer is re-reported every RETRY_MS until the main thread replaces it
 * (new endAt or no longer running), so a failed/abandoned attempt — e.g. the tab
 * that held the Web Lock closed mid-transaction — is retried instead of stalling.
 */
type Watch = { id: string; endAt: number };
type Msg = { type: 'set'; timers: Watch[] };

const RETRY_MS = 2000;

const ctx = self as unknown as {
  postMessage: (m: unknown) => void;
  onmessage: ((e: MessageEvent<Msg>) => void) | null;
};

let watches: Watch[] = [];
/** key `${id}:${endAt}` → last report time */
let reported = new Map<string, number>();

ctx.onmessage = (e) => {
  if (e.data?.type !== 'set') return;
  watches = e.data.timers;
  const live = new Set(watches.map((w) => `${w.id}:${w.endAt}`));
  reported = new Map([...reported].filter(([k]) => live.has(k)));
  check();
};

function check() {
  const now = Date.now();
  for (const w of watches) {
    if (w.endAt > now) continue;
    const key = `${w.id}:${w.endAt}`;
    const last = reported.get(key);
    if (last == null || now - last >= RETRY_MS) {
      reported.set(key, now);
      ctx.postMessage({ type: 'due', id: w.id });
    }
  }
}

setInterval(check, 250);
