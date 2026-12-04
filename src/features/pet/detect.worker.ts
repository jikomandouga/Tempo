/**
 * Asks Tempo Watch what is being played (DESIGN.md 3.6). In a worker, so polling keeps its pace
 * when the tab is in the background (main-thread timers are throttled there).
 */
type Msg = { type: 'start'; url: string; everyMs: number } | { type: 'stop' };

const ctx = self as unknown as {
  postMessage: (m: unknown) => void;
  onmessage: ((e: MessageEvent<Msg>) => void) | null;
};

let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;

async function poll(url: string) {
  if (busy) return;
  busy = true;
  try {
    const ctl = new AbortController();
    const kill = setTimeout(() => ctl.abort(), 2500);
    const res = await fetch(`${url}/status`, { cache: 'no-store', signal: ctl.signal });
    clearTimeout(kill);
    const data = res.ok ? ((await res.json()) as { app?: string }) : null;
    ctx.postMessage(data?.app === 'tempo-watch' ? { type: 'status', ok: true, data } : { type: 'status', ok: false });
  } catch {
    ctx.postMessage({ type: 'status', ok: false });
  } finally {
    busy = false;
  }
}

ctx.onmessage = (e) => {
  if (timer) clearInterval(timer);
  timer = null;
  if (e.data?.type !== 'start') return;
  const { url, everyMs } = e.data;
  void poll(url);
  timer = setInterval(() => void poll(url), everyMs);
};

export {};
