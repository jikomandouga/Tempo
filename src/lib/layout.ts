/** Column layout for overlapping timeline blocks (Google Calendar style). */
export interface Span {
  id: string;
  start: number;
  end: number;
}

export interface Placed {
  col: number;
  cols: number;
}

export function layoutColumns(spans: Span[]): Map<string, Placed> {
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end);
  const result = new Map<string, Placed>();
  let cluster: { id: string; col: number }[] = [];
  let colEnds: number[] = [];
  let clusterEnd = -Infinity;

  const flush = () => {
    const cols = colEnds.length;
    for (const c of cluster) result.set(c.id, { col: c.col, cols });
    cluster = [];
    colEnds = [];
  };

  for (const s of sorted) {
    if (s.start >= clusterEnd) flush();
    let col = colEnds.findIndex((end) => end <= s.start);
    if (col === -1) {
      col = colEnds.length;
      colEnds.push(s.end);
    } else colEnds[col] = s.end;
    cluster.push({ id: s.id, col });
    clusterEnd = Math.max(clusterEnd === -Infinity ? s.end : clusterEnd, s.end);
  }
  flush();
  return result;
}
