import { describe, expect, it } from 'vitest';
import { fmtMinutes, parseTimeInput } from './time';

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

describe('fmtMinutes', () => {
  it('rounds before splitting into hours', () => {
    expect(fmtMinutes(59.6)).toBe('1時間');
    expect(fmtMinutes(119.6)).toBe('2時間');
    expect(fmtMinutes(119.4)).toBe('1時間59分');
    expect(fmtMinutes(-1)).toBe('0分');
    expect(fmtMinutes(25)).toBe('25分');
  });
});
