/** Deliver something once across tabs: a Web Lock serializes tabs, localStorage remembers what fired. */
import { MIN } from '../../lib/time';

const FIRED_KEY = 'tempo.firedReminders';
const KEEP_MS = 36 * 60 * MIN;

export async function claimOnce(key: string, now = Date.now()): Promise<boolean> {
  const mark = () => {
    try {
      const fired = JSON.parse(localStorage.getItem(FIRED_KEY) ?? '{}') as Record<string, number>;
      if (fired[key]) return false;
      for (const [k, t] of Object.entries(fired)) if (now - t > KEEP_MS) delete fired[k];
      fired[key] = now;
      localStorage.setItem(FIRED_KEY, JSON.stringify(fired));
      return true;
    } catch {
      // Storage blocked: deliver anyway (a rare duplicate beats a silent miss).
      return true;
    }
  };
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request(`tempo-reminder-${key}`, { ifAvailable: true }, (lock) => (lock ? mark() : false));
  }
  return mark();
}
