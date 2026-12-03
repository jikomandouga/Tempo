import { type InputHTMLAttributes, useState } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max'> & {
  value: number;
  min: number;
  max: number;
  onCommit: (v: number) => void;
};

/**
 * A number field that can be cleared and retyped: the typed text is kept while editing,
 * valid whole numbers are saved as they are typed, and leaving the field clamps the value
 * (an empty field goes back to the saved one).
 */
export function NumInput({ value, min, max, onCommit, onBlur, ...rest }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      {...rest}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={draft ?? String(value)}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const v = Number(raw);
        if (raw.trim() !== '' && Number.isInteger(v) && v >= min && v <= max && v !== value) onCommit(v);
      }}
      onBlur={(e) => {
        if (draft !== null) {
          const v = Number(draft);
          if (draft.trim() !== '' && Number.isFinite(v)) {
            const c = Math.round(Math.min(max, Math.max(min, v)));
            if (c !== value) onCommit(c);
          }
          setDraft(null);
        }
        onBlur?.(e);
      }}
    />
  );
}
