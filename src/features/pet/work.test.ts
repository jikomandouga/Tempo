import { describe, expect, it } from 'vitest';
import { currentWork, pickWorkAnim, WORK_ANIMS, workAnimDelay } from './work';

describe('work loops', () => {
  it('never picks the loop that is playing', () => {
    for (const prev of WORK_ANIMS) {
      for (const r of [0, 0.25, 0.5, 0.75, 0.999999]) expect(pickWorkAnim(prev, () => r)).not.toBe(prev);
    }
  });
  it('can reach every other loop', () => {
    const seen = new Set([0, 0.3, 0.55, 0.8].map((r) => pickWorkAnim('pump', () => r)));
    expect([...seen].sort()).toEqual(WORK_ANIMS.filter((a) => a !== 'pump').sort());
  });
  it('switches after 20 to 45 seconds', () => {
    expect(workAnimDelay(() => 0)).toBe(20_000);
    expect(workAnimDelay(() => 0.999999)).toBeLessThan(45_000);
  });
  it('keeps the loop until its time is up (a remounted pet does not pick again), then changes it', () => {
    const a = currentWork(1_000_000);
    expect(currentWork(1_000_000 + 1)).toBe(a);
    expect(currentWork(a.until - 1).anim).toBe(a.anim);
    const b = currentWork(a.until);
    expect(b.anim).not.toBe(a.anim);
    expect(b.until).toBeGreaterThanOrEqual(a.until + 20_000);
  });
});
