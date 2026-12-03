import { describe, expect, it } from 'vitest';
import { parseTimeInput } from './time';

describe('parseTimeInput', () => {
  it('reads minutes, m:s, h:m:s and Japanese units', () => {
    expect(parseTimeInput('25')).toBe(25 * 60_000);
    expect(parseTimeInput('12:30')).toBe(12.5 * 60_000);
    expect(parseTimeInput('1:05:00')).toBe(65 * 60_000);
    expect(parseTimeInput('１時間３０分')).toBe(90 * 60_000);
    expect(parseTimeInput('90秒')).toBe(90_000);
    expect(parseTimeInput('1:75')).toBeNull();
    expect(parseTimeInput('abc')).toBeNull();
  });
});
