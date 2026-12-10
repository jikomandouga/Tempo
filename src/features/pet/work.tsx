/**
 * The pet working hard beside a running work timer in Focus (DESIGN.md 3.6): a few short loops,
 * one at a time, switching now and then. Pure SVG + CSS (app.css `pet--work-*`); motion stops and
 * the effects hide when the user or the system asks for reduced motion, and while the pet is sick.
 */
import { Drop, G, Sparkle } from './spriteParts';

export const WORK_ANIMS = ['pump', 'dash', 'strain', 'spark', 'fire'] as const;
export type WorkAnim = (typeof WORK_ANIMS)[number];

/** A loop other than `prev` (so a switch is always visible). */
export function pickWorkAnim(prev?: WorkAnim, rand: () => number = Math.random): WorkAnim {
  const pool = WORK_ANIMS.filter((a) => a !== prev);
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
}

/** How long one loop stays before the next: 20–45 s. */
export const workAnimDelay = (rand: () => number = Math.random) => 20_000 + Math.floor(rand() * 25_000);

/** The loop playing now and when it hands over; outlives the sprite, so a remount keeps it. */
let shared: { anim: WorkAnim; until: number } | null = null;

/** The loop for `now`: the same one until its time is up, then another. */
export function currentWork(now: number, rand: () => number = Math.random): { anim: WorkAnim; until: number } {
  if (!shared || now >= shared.until) shared = { anim: pickWorkAnim(shared?.anim, rand), until: now + workAnimDelay(rand) };
  return shared;
}

/** Effects drawn behind the pet (flames). */
export function WorkFxBack({ anim }: { anim: WorkAnim }) {
  if (anim !== 'fire') return null;
  const flame = (x: number, h: number) =>
    `M${x} ${G}C${x - 9} ${G - 3} ${x - 8} ${G - h * 0.55} ${x - 2} ${G - h * 0.7}C${x - 2} ${G - h * 0.5} ${x + 1} ${G - h * 0.45} ${x + 1} ${G - h * 0.45}C${x + 1} ${G - h * 0.75} ${x + 4} ${G - h * 0.9} ${x + 6} ${G - h}C${x + 5} ${G - h * 0.7} ${x + 10} ${G - h * 0.5} ${x + 8} ${G - h * 0.25}C${x + 7} ${G - 4} ${x + 4} ${G} ${x} ${G}Z`;
  return (
    <g className="workfx workfx--back">
      {[
        [20, 30],
        [100, 34],
        [36, 18],
        [86, 20],
      ].map(([x, h], i) => (
        <g key={i} className="workfx__flame" style={{ animationDelay: `${-i * 0.13}s` }}>
          <path className="workfx__flame-out" d={flame(x, h)} />
          <path className="workfx__flame-in" d={flame(x + 1, h * 0.55)} />
        </g>
      ))}
    </g>
  );
}

/** Effects drawn in front of the pet. */
export function WorkFxFront({ anim }: { anim: WorkAnim }) {
  switch (anim) {
    case 'pump':
      // 「ふんっ」: short burst marks on both sides, in time with each hop.
      return (
        <g className="workfx">
          {[
            [18, 44, -1],
            [102, 44, 1],
          ].map(([x, y, side]) => (
            <g key={x} className="workfx__burst">
              <path className="workfx__line" d={`M${x} ${y}l${side * 6} -6M${x - side * 2} ${y + 8}l${side * 8} 0M${x} ${y + 16}l${side * 6} 6`} />
            </g>
          ))}
        </g>
      );
    case 'dash':
      // Running in place: speed lines streaming back and puffs of dust at the feet.
      return (
        <g className="workfx">
          {[62, 76, 90].map((y, i) => (
            <path key={y} className="workfx__line workfx__speed" style={{ animationDelay: `${-i * 0.18}s` }} d={`M${24 - i * 2} ${y}h-14`} />
          ))}
          {[0, 1].map((i) => (
            <circle key={i} className="workfx__dust" style={{ animationDelay: `${-i * 0.3}s` }} cx={34 - i * 6} cy={G - 3} r={3.5} />
          ))}
        </g>
      );
    case 'strain':
      // Giving it everything: sweat flying off both sides.
      return (
        <g className="workfx">
          {[
            [92, 44, 'r'],
            [28, 50, 'l'],
            [96, 60, 'r'],
          ].map(([x, y, dir], i) => (
            <g key={i} className={`workfx__sweat workfx__sweat--${dir}`} style={{ animationDelay: `${-i * 0.45}s` }}>
              <Drop x={x as number} y={y as number} s={3} />
            </g>
          ))}
        </g>
      );
    case 'spark':
      // In the zone: sparkles winking in and out around the pet.
      return (
        <g className="workfx">
          {[
            [18, 40, 5],
            [102, 52, 4.5],
            [24, 78, 3.5],
            [98, 30, 3.5],
          ].map(([x, y, s], i) => (
            <g key={i} className="workfx__twinkle" style={{ animationDelay: `${-i * 0.4}s` }}>
              <Sparkle x={x} y={y} s={s} />
            </g>
          ))}
        </g>
      );
    default:
      return null;
  }
}
