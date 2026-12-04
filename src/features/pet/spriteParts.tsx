/** Shared pieces of the pet sprites (DESIGN.md 3.6): the 120×120 stage, sparkles, drops and the egg. */

export const G = 106; // ground line
export const CX = 60;

export const r1 = (n: number) => Math.round(n * 10) / 10;

export function Sparkle({ x, y, s, className = 'pet__spark' }: { x: number; y: number; s: number; className?: string }) {
  const [a, b, c, d] = [r1(y - s), r1(x + s), r1(y + s), r1(x - s)];
  return <path className={className} d={`M${x} ${a}Q${x} ${y} ${b} ${y}Q${x} ${y} ${x} ${c}Q${x} ${y} ${d} ${y}Q${x} ${y} ${x} ${a}Z`} />;
}

export function Drop({ x, y, s }: { x: number; y: number; s: number }) {
  return <path className="pet__drop" d={`M${r1(x)} ${r1(y - s * 1.7)}Q${r1(x + s)} ${r1(y - s * 0.2)} ${r1(x + s)} ${r1(y + s * 0.2)}A${r1(s)} ${r1(s)} 0 0 1 ${r1(x - s)} ${r1(y + s * 0.2)}Q${r1(x - s)} ${r1(y - s * 0.2)} ${r1(x)} ${r1(y - s * 1.7)}Z`} />;
}

export const EGG = `M60 ${G - 64}C77 ${G - 64} 86 ${G - 38} 86 ${G - 24}C86 ${G - 9} 75 ${G} 60 ${G}C45 ${G} 34 ${G - 9} 34 ${G - 24}C34 ${G - 38} 43 ${G - 64} 60 ${G - 64}Z`;

/** A ribbon bow centered at (x, y): two loops and a knot. */
export function Bow({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  const loop = (d: -1 | 1) =>
    `M${x} ${y}C${r1(x + d * 3.5 * s)} ${r1(y - 5 * s)} ${r1(x + d * 8 * s)} ${r1(y - 3.2 * s)} ${r1(x + d * 7.2 * s)} ${r1(y + 1.4 * s)}C${r1(x + d * 6.6 * s)} ${r1(y + 4.6 * s)} ${r1(x + d * 3 * s)} ${r1(y + 3 * s)} ${x} ${y}Z`;
  return (
    <g>
      <path className="girl__ribbon" d={loop(-1)} />
      <path className="girl__ribbon" d={loop(1)} />
      <ellipse className="girl__ribbon" cx={x} cy={y} rx={r1(1.7 * s)} ry={r1(2 * s)} />
    </g>
  );
}
