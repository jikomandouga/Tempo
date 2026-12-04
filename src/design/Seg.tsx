import { useRef } from 'react';

/**
 * Segmented single choice (radio group). type="button" so it never submits a surrounding form.
 * Keyboard as a WAI-ARIA radio group: one Tab stop (the checked option), arrows move and select.
 */
export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const hasChecked = options.some(([v]) => v === value);
  return (
    <div
      ref={ref}
      className="seg"
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        e.stopPropagation(); // arrows here never move timeline selection etc.
        const i = Math.max(0, options.findIndex(([v]) => v === value));
        const n = (i + d + options.length) % options.length;
        onChange(options[n][0]);
        (ref.current?.querySelectorAll<HTMLButtonElement>('[role=radio]')[n])?.focus();
      }}
    >
      {options.map(([v, l], i) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          tabIndex={value === v || (!hasChecked && i === 0) ? 0 : -1}
          className={`seg__opt ${value === v ? 'is-on' : ''}`}
          onClick={() => onChange(v)}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
