import { describe, expect, it } from 'vitest';
import { storageErrorMessage } from './storageErrors';

describe('storageErrorMessage', () => {
  it('recognizes quota and closed-database errors (also wrapped by Dexie)', () => {
    expect(storageErrorMessage({ name: 'QuotaExceededError' })).toContain('いっぱい');
    expect(storageErrorMessage({ name: 'AbortError', inner: { name: 'QuotaExceededError' } })).toContain('いっぱい');
    expect(storageErrorMessage({ name: 'DatabaseClosedError' })).toContain('再読み込み');
    expect(storageErrorMessage(new TypeError('x'))).toBeNull();
    expect(storageErrorMessage(undefined)).toBeNull();
  });
});
