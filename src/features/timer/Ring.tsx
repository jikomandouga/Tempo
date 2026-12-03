import { useId } from 'react';

/** Progress ring (Goal-gradient effect). `value` 0..1 of elapsed progress; the ring shows what remains. */
export function Ring({
  value,
  size = 160,
  stroke = 10,
  tone = 'accent',
  children,
}: {
  value: number;
  size?: number;
  stroke?: number;
  tone?: 'accent' | 'break' | 'muted';
  children?: React.ReactNode;
}) {
  // Several rings render at once (Today, Focus, mini rings): each needs its own gradient id.
  const gid = `ring-grad-${useId().replace(/:/g, '')}`;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const remaining = Math.min(1, Math.max(0, 1 - value));
  return (
    <div className={`ring ring--${tone}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" className="ring__stop-a" />
            <stop offset="100%" className="ring__stop-b" />
          </linearGradient>
        </defs>
        <circle className="ring__track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" />
        <circle
          className="ring__bar"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          fill="none"
          stroke={`url(#${gid})`}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - remaining)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="ring__inner">{children}</div>
    </div>
  );
}
