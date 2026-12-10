/**
 * The pet (DESIGN.md 3.6): an original round creature whose sprout is a pair of clock hands, or an
 * original chibi girl (Girl.tsx). 6 stages (egg → legend) × 5 moods, plus a 「がんばる」 pose for Focus
 * (still, or moving with one of the work loops in work.tsx).
 * Motion (bob, blink, sway) stops when the user or the system asks for reduced motion (app.css).
 */
import { useId } from 'react';
import type { PetKind, PetSkin } from '../../db/types';
import type { Mood } from './pet';
import { Girl, GIRL_SCALE, GIRL_SHADOW } from './Girl';
import { Bow, CX, Drop, EGG, G, r1, Sparkle } from './spriteParts';
import { type WorkAnim, WorkFxBack, WorkFxFront } from './work';

const RADIUS = [0, 20, 25, 29, 33, 36];

/** A leaf at the tip of a hand, pointing the way the hand points. */
function Leaf({ from, to }: { from: [number, number]; to: [number, number] }) {
  const ang = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const x = r1(to[0] + Math.cos(ang) * 4);
  const y = r1(to[1] + Math.sin(ang) * 4);
  return <ellipse className="pet__leaf" cx={x} cy={y} rx={5.5} ry={3} transform={`rotate(${r1((ang * 180) / Math.PI)} ${x} ${y})`} />;
}

function Egg({ mood, crack, uid, kind }: { mood: Mood; crack: boolean; uid: string; kind: PetKind }) {
  const tilt = mood === 'sad' || mood === 'sick';
  const zig = Array.from({ length: 9 }, (_, i) => `${i ? 'L' : 'M'}${34 + i * 6.5} ${G - (i % 2 ? 35 : 30)}`).join('');
  return (
    <>
      <g transform={tilt ? `rotate(-7 60 ${G})` : undefined}>
        <clipPath id={`${uid}c`}>
          <path d={EGG} />
        </clipPath>
        <path className="pet__body" fill={`url(#${uid}g)`} d={EGG} />
        {kind === 'girl' ? (
          <>
            <g clipPath={`url(#${uid}c)`}>
              <path className="girl__egg-band" d={`M30 ${G - 31}Q60 ${G - 25} 90 ${G - 31}`} />
              <circle className="girl__egg-dot" cx="48" cy={G - 50} r="2.6" />
              <circle className="girl__egg-dot" cx="71" cy={G - 46} r="2" />
              <circle className="girl__egg-dot" cx="52" cy={G - 12} r="2.4" />
              <circle className="girl__egg-dot" cx="73" cy={G - 15} r="2" />
            </g>
            <Bow x={60} y={G - 28} />
          </>
        ) : (
          <g clipPath={`url(#${uid}c)`}>
            <path className="pet__band" d={zig} />
            <circle className="pet__spot" cx="50" cy={G - 48} r="3" />
            <circle className="pet__spot" cx="71" cy={G - 14} r="4" />
            <circle className="pet__spot" cx="72" cy={G - 47} r="2" />
          </g>
        )}
        {crack && <path className="pet__crack" d={`M46 ${G - 54}L51 ${G - 47}L47 ${G - 42}L53 ${G - 37}`} />}
      </g>
      {mood === 'happy' && (
        <>
          <Sparkle x={26} y={G - 56} s={5} />
          <Sparkle x={94} y={G - 44} s={4} />
        </>
      )}
      {mood === 'good' && <Sparkle x={93} y={G - 52} s={4} />}
      {mood === 'sick' && <Drop x={84} y={G - 58} s={3.2} />}
    </>
  );
}

function Creature({ stage, mood, focus, uid }: { stage: number; mood: Mood; focus: boolean; uid: string }) {
  const r = RADIUS[stage];
  const cy = G - r;
  const top = cy - r + 1;
  const face: Mood | 'focus' = focus ? 'focus' : mood;
  const sick = face === 'sick';

  // Sprout: clock hands at about 10 past 10.
  const long: [number, number] = [r1(CX + r * 0.3), r1(top - r * 0.5)];
  const short: [number, number] = [r1(CX - r * 0.24), r1(top - r * 0.32)];
  const hub: [number, number] = [CX, top];

  const ex = r * 0.36;
  const ey = cy - r * 0.06;
  const e = Math.max(2.6, r * 0.11);
  const my = cy + r * 0.18;
  const w = r * (face === 'happy' ? 0.14 : 0.15);

  const eye = (side: -1 | 1) => {
    const x = r1(CX + side * ex);
    const y = r1(ey);
    // Brows: `in` is the end toward the middle of the face.
    const brow = (outY: number, inY: number) => (
      <path className="pet__line" d={`M${r1(x + side * e * 1.2)} ${r1(y + outY)}L${r1(x - side * e * 1.0)} ${r1(y + inY)}`} />
    );
    switch (face) {
      case 'happy':
        return <path key={side} className="pet__line" d={`M${r1(x - e)} ${r1(y + e * 0.4)}Q${x} ${r1(y - e * 1.1)} ${r1(x + e)} ${r1(y + e * 0.4)}`} />;
      case 'sick':
        return <path key={side} className="pet__eye" d={`M${r1(x - e)} ${y}H${r1(x + e)}A${r1(e)} ${r1(e)} 0 0 1 ${r1(x - e)} ${y}Z`} />;
      case 'sad':
        return (
          <g key={side}>
            <circle className="pet__eye" cx={x} cy={r1(y + e * 0.2)} r={r1(e * 0.85)} />
            {brow(-e * 1.3, -e * 2.1)}
          </g>
        );
      case 'focus':
        return (
          <g key={side}>
            <circle className="pet__eye" cx={x} cy={y} r={r1(e)} />
            <circle className="pet__glint" cx={r1(x + e * 0.35)} cy={r1(y - e * 0.35)} r={r1(e * 0.35)} />
            {brow(-e * 2.1, -e * 1.4)}
          </g>
        );
      default:
        return (
          <g key={side}>
            <circle className="pet__eye" cx={x} cy={y} r={r1(e)} />
            <circle className="pet__glint" cx={r1(x + e * 0.35)} cy={r1(y - e * 0.35)} r={r1(e * 0.35)} />
          </g>
        );
    }
  };

  const mouth = (() => {
    const a = r1(CX - w);
    const b = r1(CX + w);
    const y = r1(my);
    switch (face) {
      case 'happy':
        return (
          <g>
            <path className="pet__mouth-in" d={`M${r1(CX - w * 1.2)} ${y}H${r1(CX + w * 1.2)}Q${r1(CX + w * 1.2)} ${r1(my + w * 1.6)} ${CX} ${r1(my + w * 1.6)}Q${r1(CX - w * 1.2)} ${r1(my + w * 1.6)} ${r1(CX - w * 1.2)} ${y}Z`} />
            <ellipse className="pet__tongue" cx={CX} cy={r1(my + w * 1.15)} rx={r1(w * 0.6)} ry={r1(w * 0.35)} />
          </g>
        );
      case 'good':
        return <path className="pet__line" d={`M${a} ${y}Q${CX} ${r1(my + w * 1.2)} ${b} ${y}`} />;
      case 'sad':
        return <path className="pet__line" d={`M${a} ${r1(my + w * 0.6)}Q${CX} ${r1(my - w * 0.3)} ${b} ${r1(my + w * 0.6)}`} />;
      case 'sick': {
        const s = (w * 2.4) / 6;
        return <path className="pet__line" d={`M${r1(CX - w * 1.2)} ${r1(my + w * 0.3)}q${r1(s)} ${r1(-w * 0.5)} ${r1(s * 2)} 0t${r1(s * 2)} 0t${r1(s * 2)} 0`} />;
      }
      case 'focus':
        return <path className="pet__line" d={`M${a} ${r1(my + w * 0.3)}L${b} ${r1(my + w * 0.3)}`} />;
      default:
        return <path className="pet__line" d={`M${a} ${y}Q${CX} ${r1(my + w * 0.6)} ${b} ${y}`} />;
    }
  })();

  // Arms: up when happy, down when low.
  const armY = face === 'happy' ? cy - r * 0.2 : face === 'sad' || sick ? cy + r * 0.45 : cy + r * 0.25;
  const armRot = face === 'happy' ? -35 : face === 'sad' || sick ? 10 : 25;

  return (
    <>
      {stage === 5 && <ellipse className="pet__halo" cx={CX} cy={r1(top - r * 0.8)} rx={r1(r * 0.5)} ry={r1(r * 0.12)} />}
      <g className="pet__sprout" style={{ transformOrigin: `${hub[0]}px ${hub[1]}px` }}>
        {stage === 1 ? (
          <>
            <path className="pet__hand" d={`M${CX} ${top}L${CX} ${r1(top - 8)}`} />
            <Leaf from={[CX, top]} to={[CX + 1.5, top - 8]} />
          </>
        ) : (
          <>
            <path className="pet__hand" d={`M${hub[0]} ${hub[1]}L${long[0]} ${long[1]}`} />
            <path className="pet__hand" d={`M${hub[0]} ${hub[1]}L${short[0]} ${short[1]}`} />
            {stage >= 3 && stage < 5 && <Leaf from={hub} to={long} />}
            {stage >= 4 && <Leaf from={hub} to={short} />}
            {stage === 5 && <Sparkle className="pet__star" x={long[0]} y={long[1]} s={6} />}
          </>
        )}
        <circle className="pet__hub" cx={CX} cy={top} r={stage === 1 ? 2.2 : 2.8} />
      </g>
      {stage >= 2 && (
        <>
          <ellipse className="pet__foot" cx={r1(CX - r * 0.42)} cy={G - 1} rx={r1(r * 0.22)} ry={r1(r * 0.11)} />
          <ellipse className="pet__foot" cx={r1(CX + r * 0.42)} cy={G - 1} rx={r1(r * 0.22)} ry={r1(r * 0.11)} />
        </>
      )}
      {sick ? (
        <ellipse className="pet__body" fill={`url(#${uid}g)`} cx={CX} cy={r1(cy + r * 0.07)} rx={r1(r * 1.04)} ry={r1(r * 0.93)} />
      ) : (
        <circle className="pet__body" fill={`url(#${uid}g)`} cx={CX} cy={cy} r={r} />
      )}
      {stage >= 3 &&
        ([-1, 1] as const).map((side) => {
          const x = r1(CX + side * r * 0.98);
          const y = r1(armY);
          return <ellipse key={side} className="pet__arm" cx={x} cy={y} rx={r1(r * 0.12)} ry={r1(r * 0.2)} transform={`rotate(${side * armRot} ${x} ${y})`} />;
        })}
      {stage >= 4 && (
        <g>
          <circle className="pet__belly" cx={CX} cy={r1(cy + r * 0.62)} r={r1(r * 0.22)} />
          {[0, 90, 180, 270].map((deg) => {
            const a = (deg * Math.PI) / 180;
            const R = r * 0.22;
            const by = cy + r * 0.62;
            return <path key={deg} className="pet__tick" d={`M${r1(CX + Math.sin(a) * R * 0.62)} ${r1(by - Math.cos(a) * R * 0.62)}L${r1(CX + Math.sin(a) * R * 0.85)} ${r1(by - Math.cos(a) * R * 0.85)}`} />;
          })}
          <path className="pet__tick" d={`M${CX} ${r1(cy + r * 0.62)}l0 ${r1(-r * 0.12)}M${CX} ${r1(cy + r * 0.62)}l${r1(r * 0.09)} 0`} />
        </g>
      )}
      {face !== 'sick' && face !== 'sad' && (
        <>
          <circle className="pet__cheek" cx={r1(CX - r * 0.62)} cy={r1(cy + r * 0.14)} r={r1(r * 0.11)} />
          <circle className="pet__cheek" cx={r1(CX + r * 0.62)} cy={r1(cy + r * 0.14)} r={r1(r * 0.11)} />
        </>
      )}
      <g className="pet__eyes">
        {eye(-1)}
        {eye(1)}
      </g>
      {mouth}
      {face === 'focus' && (
        <>
          <clipPath id={`${uid}c`}>
            <circle cx={CX} cy={cy} r={r - 1.2} />
          </clipPath>
          <rect className="pet__headband" x={CX - r} y={r1(cy - r * 0.66)} width={r * 2} height={r1(r * 0.17)} clipPath={`url(#${uid}c)`} />
          <path className="pet__tail" d={`M${r1(CX + r * 0.9)} ${r1(cy - r * 0.6)}l9 -5l-2 7zM${r1(CX + r * 0.9)} ${r1(cy - r * 0.55)}l8 4l-7 2z`} />
        </>
      )}
      {face === 'happy' && (
        <>
          <Sparkle x={r1(CX - r - 7)} y={r1(cy - r * 0.45)} s={5} />
          <Sparkle x={r1(CX + r + 8)} y={r1(cy - r * 0.1)} s={4} />
        </>
      )}
      {face === 'sad' && <Drop x={CX - ex - e * 0.4} y={ey + e * 2.9} s={e * 0.7} />}
      {sick && <Drop x={CX + r * 0.8} y={cy - r * 0.62} s={3.2} />}
    </>
  );
}

export interface PetSpriteProps {
  /** The look (default: the round creature). */
  kind?: PetKind;
  /** Unlocked look (P5); the egg and a sick pet keep their own colors. */
  skin?: PetSkin;
  stage: number;
  mood: Mood;
  size?: number;
  /** 'focus': the 「がんばる」 pose shown while a work timer runs. */
  pose?: 'focus';
  /** With pose 'focus': the pet works hard with this loop instead of standing still (not when sick). */
  work?: WorkAnim;
  /** The egg shows a crack when it is about to hatch. */
  crack?: boolean;
  /** Accessible name; leave out when the text next to it already says it. */
  label?: string;
  className?: string;
}

export function PetSprite({ kind = 'tama', skin = 'default', stage, mood, size = 64, pose, work, crack = false, label, className = '' }: PetSpriteProps) {
  const anim = pose === 'focus' && mood !== 'sick' ? work : undefined;
  const uid = `pet${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const s = Math.max(0, Math.min(5, Math.round(stage)));
  const r = RADIUS[s] || 24;
  const shadow = s > 0 && kind === 'girl' ? GIRL_SHADOW * GIRL_SCALE[s] : r * 0.95;
  return (
    <svg
      viewBox="0 0 120 120"
      width={size}
      height={size}
      className={`pet pet--${kind} pet--s${s} pet--${mood}${skin !== 'default' ? ` pet--skin-${skin}` : ''}${anim ? ` pet--work pet--work-${anim}` : pose ? ' pet--still' : ''} ${className}`.trim()}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <defs>
        <radialGradient id={`${uid}g`} cx="38%" cy="32%" r="78%">
          <stop offset="0" className="pet__hi" />
          <stop offset="1" className="pet__lo" />
        </radialGradient>
      </defs>
      <ellipse className="pet__shadow" cx={CX} cy={G + 2} rx={r1(shadow)} ry={3.2} />
      {anim && <WorkFxBack anim={anim} />}
      <g className="pet__bob">
        {s === 0 ? (
          <Egg mood={mood} crack={crack} uid={uid} kind={kind} />
        ) : kind === 'girl' ? (
          <Girl stage={s} mood={mood} focus={pose === 'focus'} uid={uid} />
        ) : (
          <Creature stage={s} mood={mood} focus={pose === 'focus'} uid={uid} />
        )}
      </g>
      {anim && <WorkFxFront anim={anim} />}
    </svg>
  );
}
