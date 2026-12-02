/**
 * Background watchdog. Main-thread timers are throttled in hidden tabs, but a
 * dedicated worker keeps polling, so endAt is noticed within ~250ms.
 * It only reports "due"; the main thread decides (atomically) whether to ring.
 */
type Watch = { id: string; endAt: number };
type Msg = { type: 'set'; timers: Watch[] };

const ctx = self as unknown as {
  postMessage: (m: unknown) => void;
  onmessage: ((e: MessageEvent<Msg>) => void) | null;
};

let watches: Watch[] = [];
let reported = new Set<string>();

ctx.onmessage = (e) => {
  if (e.data?.type !== 'set') return;
  watches = e.data.timers;
  const live = new Set(watches.map((w) => `${w.id}:${w.endAt}`));
  reported = new Set([...reported].filter((k) => live.has(k)));
  check();
};

function check() {
  const now = Date.now();
  for (const w of watches) {
    const key = `${w.id}:${w.endAt}`;
    if (w.endAt <= now && !reported.has(key)) {
      reported.add(key);
      ctx.postMessage({ type: 'due', id: w.id });
    }
  }
}

setInterval(check, 250);
