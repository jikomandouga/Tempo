import { type ReactNode, useRef } from 'react';

/**
 * Segmented single choice (radio group). type="button" so it never submits a surrounding form.
 * Keyboard as a WAI-ARIA radio group: one Tab stop (the checked option), arrows move and select.
 * An option's label may hold a picture; its text names the option.
 * An option can be disabled (shown, but skipped by the arrows and not chosen).
 */
export interface SegOptionMeta {
  disabled?: boolean;
  /** Extra words for assistive tech (why it is disabled). */
  description?: string;
}

export function Seg<T extends string>({
  value,
  options,
  onChange,
  label,
  className = '',
}: {
  value: T;
  options: [T, ReactNode, SegOptionMeta?][];
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const enabled = (i: number) => !options[i][2]?.disabled;
  const hasChecked = options.some(([v], i) => v === value && enabled(i));
  const first = options.findIndex((_, i) => enabled(i));
  return (
    <div
      ref={ref}
      className={`seg ${className}`.trim()}
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        e.stopPropagation(); // arrows here never move timeline selection etc.
        const i = Math.max(0, options.findIndex(([v]) => v === value));
        let n = i;
        for (let k = 0; k < options.length; k++) {
          n = (n + d + options.length) % options.length;
          if (enabled(n)) break;
        }
        if (!enabled(n) || n === i) return;
        onChange(options[n][0]);
        (ref.current?.querySelectorAll<HTMLButtonElement>('[role=radio]')[n])?.focus();
      }}
    >
      {options.map(([v, l, meta], i) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          aria-disabled={meta?.disabled || undefined}
          tabIndex={(value === v && !meta?.disabled) || (!hasChecked && i === first) ? 0 : -1}
          className={`seg__opt ${value === v ? 'is-on' : ''} ${meta?.disabled ? 'is-locked' : ''}`.trim()}
          onClick={() => !meta?.disabled && onChange(v)}
        >
          {l}
          {meta?.description && <span className="sr-only">({meta.description})</span>}
        </button>
      ))}
    </div>
  );
}
