import { describe, expect, it } from 'vitest';
import { fromLocalInput, parseTags, toLocalInput } from './TaskEditor';

describe('task editor helpers', () => {
  it('round-trips a local datetime and parses tags', () => {
    const t = new Date(2026, 11, 5, 18, 30).getTime();
    expect(toLocalInput(t)).toBe('2026-12-05T18:30');
    expect(fromLocalInput('2026-12-05T18:30')).toBe(t);
    expect(fromLocalInput('')).toBeUndefined();
    expect(parseTags('#仕事 資料, 急ぎ、#仕事')).toEqual(['仕事', '資料', '急ぎ']);
  });
});
