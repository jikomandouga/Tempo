import { describe, expect, it } from 'vitest';
import { withOrigins } from './install-core.mjs';
import { DEFAULT_ORIGINS } from './lib.mjs';

describe('withOrigins', () => {
  it('starts from the local addresses and adds where the exe came from', () => {
    expect(withOrigins(null, ['https://you.github.io']).origins).toEqual([...DEFAULT_ORIGINS, 'https://you.github.io']);
  });
  it('keeps your own list and settings, without duplicates', () => {
    const c = withOrigins({ origins: ['https://a.example', 'https://you.github.io'], extraExes: ['x.exe'] }, ['https://you.github.io', '']);
    expect(c).toEqual({ origins: ['https://a.example', 'https://you.github.io'], extraExes: ['x.exe'] });
  });
});
