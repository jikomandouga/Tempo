import { describe, expect, it } from 'vitest';
import { firstGap } from './placeToday';

describe('firstGap', () => {
  it('finds the earliest gap that fits, skipping overlaps', () => {
    const busy: [number, number][] = [[10, 20], [25, 40], [5, 12]];
    expect(firstGap(busy, 0, 100, 5)).toBe(0);
    expect(firstGap(busy, 6, 100, 5)).toBe(20);
    expect(firstGap(busy, 6, 100, 10)).toBe(40);
    expect(firstGap(busy, 6, 45, 10)).toBeNull();
  });
});
