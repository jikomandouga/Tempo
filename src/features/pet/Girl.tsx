/**
 * The pet as an original anime-style chibi girl (DESIGN.md 3.6). Same stages and moods as the
 * round creature: she grows in size, hair and outfit, and stays chibi and fully dressed at every
 * stage. Her ahoge is a pair of clock hands, like the creature's sprout.
 * Drawn at full size (the legend stage), then scaled down to stand on the same ground line.
 */
import type { Mood } from './pet';
import { Bow, Drop, G, r1, Sparkle } from './spriteParts';

/** Size of each stage (index = stage; the egg is drawn by PetSprite). */
export const GIRL_SCALE = [0, 0.7, 0.78, 0.86, 0.93, 1];
/** Half the width of her shadow at full size. */
export const GIRL_SHADOW = 21;

type Face = Mood | 'focus';
type Pt = readonly [number, number];

const EYE_Y = 56;
const EYE_DX = 10;

const HEAD = { cx: 60, cy: 50, rx: 25, ry: 23.5 };

/** Soft bangs swept a little to one side, and a side lock on each side, over the top of the head. */
const FRONT_HAIR =
  'M36 65C32 60 30 52 31.5 44C33 31 45 22.5 60 22.5C75 22.5 87 31 88.5 44C90 52 88 60 84 65' +
  'C83.5 58 81.5 52 79.5 47.5C78.5 44 77 41.5 75 40.5C74.5 43.5 73 46 69.5 48C69.5 44.5 67.5 41.5 64.5 40' +
  'C64 43.5 62.5 46 58.5 47.5C58.5 44 56.5 41.5 53.5 40.5C53 44 51 46.5 47.5 48C47.5 44.5 45.5 42 43.5 41.5' +
  'C42.5 44 41.5 46 40.5 47.5C38.5 52 36.5 58 36 65Z';
/** Where the strands of the bangs part (a thin line each, for texture). */
const BANG_LINES = 'M75 40.5Q73.6 37 72 35M64.5 40Q63.4 36.5 61.6 34.5M53.5 40.5Q52.6 37.2 50.8 35.2';

const BOB = 'M31.5 46C29 58 31 68 37.5 71.5Q60 77 82.5 71.5C89 68 91 58 88.5 46Z';
const SHOULDER = 'M31.5 46C28 60 28.5 74 33.5 83Q60 88 86.5 83C91.5 74 92 60 88.5 46Z';
const LONG = 'M31.5 46C28.5 62 29.5 78 32.5 92Q35 90 37.5 93Q40 90 43 91.5L77 91.5Q80 90 82.5 93Q85 90 87.5 92C90.5 78 91.5 62 88.5 46Z';
/** Strand lines on long hair, outside the body. */
const LONG_LINES = 'M33.4 60Q32.4 72 34.4 86M86.6 60Q87.6 72 85.6 86';
const BACK_HAIR = ['', BOB, BOB, SHOULDER, LONG, LONG];

const TWIN_TAILS = [
  'M34 35C24 34 19 46 20 58C21 66 24 72 27 76C26.5 68 28 58 31.5 50C33 46 35 41 35 37Z',
  'M86 35C96 34 101 46 100 58C99 66 96 72 93 76C93.5 68 92 58 88.5 50C87 46 85 41 85 37Z',
];

const DRESS = 'M50.5 75C48 84 45 92 41.5 98Q60 102.5 78.5 98C75 92 72 84 69.5 75Q60 78.8 50.5 75Z';
const COLLAR = ['M51 75.6Q52.6 81.6 59.4 79.8L60 78.2Q55 77.6 51 75.6Z', 'M69 75.6Q67.4 81.6 60.6 79.8L60 78.2Q65 77.6 69 75.6Z'];
/** Little wings for the legend stage (behind everything). */
const WINGS = [
  'M50 76C42 63 27 57 19.5 62C14.5 67 21 76 33 79.5C38 80.6 44 80 50 78Z',
  'M50 80C40 81 27 87 25.5 94C25.5 99.5 35 98.5 43 91C46 88 48.5 84 50 81Z',
  'M70 76C78 63 93 57 100.5 62C105.5 67 99 76 87 79.5C82 80.6 76 80 70 78Z',
  'M70 80C80 81 93 87 94.5 94C94.5 99.5 85 98.5 77 91C74 88 71.5 84 70 81Z',
];
const TIARA = 'M50.5 27.5L52 20.5L55.8 24.6L60 17.8L64.2 24.6L68 20.5L69.5 27.5Q60 25 50.5 27.5Z';

const SHOULDERS: Record<'l' | 'r', Pt> = { l: [51.5, 77.5], r: [68.5, 77.5] };

/** Where her hands are: up when happy, low when down, a raised fist for 「がんばる」. */
function handsFor(face: Face): Record<'l' | 'r', Pt> {
  switch (face) {
    case 'happy':
      return { l: [40, 67], r: [80, 67] };
    case 'sad':
    case 'sick':
      return { l: [53.5, 92.5], r: [66.5, 92.5] };
    case 'focus':
      return { l: [45.5, 90], r: [80, 69] };
    default:
      return { l: [45, 90.5], r: [75, 90.5] };
  }
}

/** Sleeve from the shoulder to the hand, bent a little outward. */
const armPath = (from: Pt, to: Pt, side: -1 | 1) =>
  `M${from[0]} ${from[1]}Q${r1((from[0] + to[0]) / 2 + side * 2)} ${r1((from[1] + to[1]) / 2)} ${to[0]} ${to[1]}`;

/** The ahoge: one strand when little, then clock hands at about 10 past 10; it droops when exhausted. */
function ahoge(stage: number, sick: boolean): string[] {
  if (sick) return ['M60 23.5Q67 18.5 71 26', 'M60 23.5Q55.5 20.5 52.5 25'];
  if (stage === 1) return ['M60 23.5Q61.5 17 65.5 13.5'];
  return ['M60 23.5Q62.5 16.5 67.5 12', 'M60 23.5Q57 19.5 52.5 17'];
}

function Eye({ side, face, uid }: { side: -1 | 1; face: Face; uid: string }) {
  const x = 60 + side * EYE_DX;
  const y = EYE_Y;
  const lash = <path className="girl__lash" d={`M${x - 5.2} ${r1(y - 3.6)}Q${x} ${r1(y - 8)} ${x + 5.2} ${r1(y - 3.6)}`} />;
  const flick = <path className="girl__lash" d={`M${r1(x + side * 5)} ${r1(y - 3.8)}l${side * 1.8} -1.5`} />;
  switch (face) {
    case 'happy':
      return <path className="girl__lash" d={`M${x - 4.6} ${y + 1}Q${x} ${r1(y - 5)} ${x + 4.6} ${y + 1}`} />;
    case 'sick':
      return (
        <g>
          <path className="girl__iris" fill={`url(#${uid}e)`} d={`M${r1(x - 4.3)} ${y}A4.3 5.2 0 0 0 ${r1(x + 4.3)} ${y}Z`} />
          <path className="girl__lash" d={`M${x - 5.2} ${r1(y - 0.2)}H${x + 5.2}`} />
          <path className="girl__bag" d={`M${x - 3.6} ${r1(y + 6.8)}Q${x} ${r1(y + 8.2)} ${x + 3.6} ${r1(y + 6.8)}`} />
        </g>
      );
    case 'sad':
      return (
        <g>
          <ellipse className="girl__iris" fill={`url(#${uid}e)`} cx={x} cy={r1(y + 0.9)} rx={4.1} ry={5.2} />
          <circle className="pet__glint" cx={r1(x - 1.3)} cy={r1(y - 1.6)} r={1.4} />
          <ellipse className="girl__tear-shine" cx={x} cy={r1(y + 3.9)} rx={2.6} ry={1.1} />
          {lash}
        </g>
      );
    default:
      return (
        <g>
          <ellipse className="girl__iris" fill={`url(#${uid}e)`} cx={x} cy={y} rx={4.5} ry={6} />
          <ellipse className="girl__pupil" cx={x} cy={r1(y + 1.2)} rx={2.1} ry={2.9} />
          <circle className="pet__glint" cx={r1(x - 1.5)} cy={r1(y - 2.5)} r={1.8} />
          <circle className="pet__glint" cx={r1(x + 1.8)} cy={r1(y + 3.2)} r={0.9} />
          {lash}
          {flick}
        </g>
      );
  }
}

/** Brows only when they say something (worried, determined); drawn over the bangs, as in anime. */
function Brows({ face }: { face: Face }) {
  if (face !== 'sad' && face !== 'focus') return null;
  return (
    <>
      {([-1, 1] as const).map((side) => {
        const x = 60 + side * EYE_DX;
        const d =
          face === 'sad'
            ? `M${r1(x + side * 4.2)} ${r1(EYE_Y - 9.4)}L${r1(x - side * 3.6)} ${r1(EYE_Y - 12.2)}`
            : `M${r1(x + side * 4.4)} ${r1(EYE_Y - 12.4)}L${r1(x - side * 3.8)} ${r1(EYE_Y - 9.6)}`;
        return <path key={side} className="girl__brow" d={d} />;
      })}
    </>
  );
}

function Mouth({ face }: { face: Face }) {
  switch (face) {
    case 'happy':
      return (
        <g>
          <path className="girl__mouth" d="M55.8 65.2H64.2Q63.8 70.8 60 70.8Q56.2 70.8 55.8 65.2Z" />
          <ellipse className="pet__tongue" cx={60} cy={69.2} rx={2.4} ry={1.2} />
        </g>
      );
    case 'good':
      return <path className="girl__line" d="M56.6 65.6Q60 69.4 63.4 65.6" />;
    case 'sad':
      return <path className="girl__line" d="M57.2 68Q60 65.6 62.8 68" />;
    case 'sick':
      return <path className="girl__line" d="M55.8 67q1 -1.1 2.1 0t2.1 0t2.1 0t2.1 0" />;
    case 'focus':
      return <path className="girl__line" d="M57 67Q60 66 63 67" />;
    default:
      return <path className="girl__line" d="M57.6 66Q60 68 62.4 66" />;
  }
}

export function Girl({ stage, mood, focus, uid }: { stage: number; mood: Mood; focus: boolean; uid: string }) {
  const face: Face = focus ? 'focus' : mood;
  const sick = face === 'sick';
  const k = GIRL_SCALE[stage] ?? 1;
  const hands = handsFor(face);
  const wand = stage === 5;
  const strands = ahoge(stage, sick);

  return (
    <g transform={`translate(60 ${G}) scale(${k}) translate(-60 -${G})`}>
      <defs>
        <linearGradient id={`${uid}h`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="girl__hair-hi" />
          <stop offset="1" className="girl__hair-mid" />
        </linearGradient>
        <linearGradient id={`${uid}e`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.15" className="girl__eye-top" />
          <stop offset="1" className="girl__eye-bottom" />
        </linearGradient>
        {sick && (
          <>
            <linearGradient id={`${uid}b`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" className="girl__shade-top" />
              <stop offset="0.6" className="girl__shade-end" />
            </linearGradient>
            <clipPath id={`${uid}f`}>
              <ellipse cx={HEAD.cx} cy={HEAD.cy} rx={HEAD.rx} ry={HEAD.ry} />
            </clipPath>
          </>
        )}
      </defs>
      <g transform={sick ? `rotate(-5 60 ${G})` : undefined}>
        {stage === 5 && WINGS.map((d) => <path key={d} className="girl__wing" d={d} />)}
        <path className="girl__hair-back" d={BACK_HAIR[stage]} />
        {stage >= 4 && <path className="girl__strand" d={LONG_LINES} />}
        {stage === 2 && TWIN_TAILS.map((d) => <path key={d} className="girl__hair" fill={`url(#${uid}h)`} d={d} />)}

        <path className="girl__limb" d="M55 95V102M65 95V102" />
        <path className="girl__leg" d="M55 95V102M65 95V102" />
        <ellipse className="girl__shoe" cx={54.6} cy={103.4} rx={4.3} ry={2.5} />
        <ellipse className="girl__shoe" cx={65.4} cy={103.4} rx={4.3} ry={2.5} />

        <path className="girl__dress" d={DRESS} />
        {stage >= 4 && <path className="girl__trim" d="M43 95.5Q60 99.8 77 95.5" />}
        {(stage === 3 || stage === 4) && <path className="girl__belt" d="M45.2 88.4Q60 91.4 74.8 88.4" />}
        {stage >= 2 && COLLAR.map((d) => <path key={d} className="girl__collar" d={d} />)}
        {stage >= 2 && <Bow x={60} y={81} s={0.55} />}

        <path className="girl__limb" d={armPath(SHOULDERS.l, hands.l, -1)} />
        <path className="girl__sleeve" d={armPath(SHOULDERS.l, hands.l, -1)} />
        <circle className="girl__hand" cx={hands.l[0]} cy={hands.l[1]} r={2.7} />
        <path className="girl__limb" d={armPath(SHOULDERS.r, hands.r, 1)} />
        <path className="girl__sleeve" d={armPath(SHOULDERS.r, hands.r, 1)} />
        {wand && <path className="girl__wand" d={`M${hands.r[0]} ${hands.r[1]}l5 -13`} />}
        <circle className="girl__hand" cx={hands.r[0]} cy={hands.r[1]} r={face === 'focus' ? 3.1 : 2.7} />
        {wand && <Sparkle className="pet__star" x={hands.r[0] + 5} y={hands.r[1] - 13} s={5} />}

        <ellipse className="girl__skin" cx={HEAD.cx} cy={HEAD.cy} rx={HEAD.rx} ry={HEAD.ry} />
        {sick && <rect x={35} y={26} width={50} height={48} fill={`url(#${uid}b)`} clipPath={`url(#${uid}f)`} />}
        {!sick && (
          <>
            <ellipse className="pet__cheek" cx={46.4} cy={63.4} rx={3.4} ry={1.9} />
            <ellipse className="pet__cheek" cx={73.6} cy={63.4} rx={3.4} ry={1.9} />
          </>
        )}
        <g className="pet__eyes">
          <Eye side={-1} face={face} uid={uid} />
          <Eye side={1} face={face} uid={uid} />
        </g>
        <Mouth face={face} />

        <g className="girl__ahoge-g">
          {strands.map((d) => (
            <g key={d}>
              <path className="girl__ahoge-ink" d={d} />
              <path className="girl__ahoge" d={d} />
            </g>
          ))}
        </g>
        <path className="girl__hair" fill={`url(#${uid}h)`} d={FRONT_HAIR} />
        <path className="girl__strand" d={BANG_LINES} />
        <path className="girl__shine" d="M42.5 31.5Q60 24.5 77.5 31.5" />

        {stage === 2 && (
          <>
            <circle className="girl__ribbon" cx={34.4} cy={36.2} r={3.2} />
            <circle className="girl__ribbon" cx={85.6} cy={36.2} r={3.2} />
          </>
        )}
        {stage === 3 && <Bow x={74} y={26.5} s={1.15} />}
        {stage === 4 && (
          <g>
            <circle className="girl__pin" cx={39} cy={36.5} r={4} />
            <path className="girl__pin-hand" d="M39 36.5V33.9M39 36.5L40.9 37.6" />
          </g>
        )}
        {stage === 5 && (
          <>
            <path className="girl__gold" d={TIARA} />
            <circle className="girl__ribbon" cx={60} cy={23.6} r={1.6} />
          </>
        )}
        {face === 'focus' && (
          <>
            <path className="pet__headband" d="M34.3 41.2Q60 33 85.7 41.2L86 45Q60 36.8 34 45Z" />
            <path className="pet__tail" d="M85.5 42.4l9 -5.2l-2 7.2zM85.5 43.4l8.4 4.2l-7.2 2.2z" />
          </>
        )}
        <Brows face={face} />

        {sick && (
          <>
            {[52, 57, 62, 67].map((x) => (
              <path key={x} className="girl__gloom" d={`M${x} 49.5V53.5`} />
            ))}
            <Drop x={87} y={40} s={2.4} />
          </>
        )}
        {face === 'sad' && <Drop x={47.6} y={65.6} s={1.7} />}
        {face === 'happy' && (
          <>
            <Sparkle x={22} y={52} s={5} />
            <Sparkle x={98} y={62} s={4} />
          </>
        )}
        {face === 'good' && <Sparkle x={97} y={46} s={3.6} />}
      </g>
    </g>
  );
}
