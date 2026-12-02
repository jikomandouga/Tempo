import { describe, expect, it } from 'vitest';
import { layoutColumns } from './layout';

describe('layoutColumns', () => {
  it('non-overlapping blocks get a full column each', () => {
    const r = layoutColumns([
      { id: 'a', start: 0, end: 10 },
      { id: 'b', start: 10, end: 20 },
    ]);
    expect(r.get('a')).toEqual({ col: 0, cols: 1 });
    expect(r.get('b')).toEqual({ col: 0, cols: 1 });
  });

  it('overlaps share the width and reuse freed columns', () => {
    const r = layoutColumns([
      { id: 'a', start: 0, end: 30 },
      { id: 'b', start: 10, end: 20 },
      { id: 'c', start: 20, end: 40 },
    ]);
    expect(r.get('a')).toEqual({ col: 0, cols: 2 });
    expect(r.get('b')).toEqual({ col: 1, cols: 2 });
    expect(r.get('c')).toEqual({ col: 1, cols: 2 });
  });
});
