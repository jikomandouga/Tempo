import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import type { TimerPreset } from '../../db/types';
import { renamePreset } from '../../db/actions';
import { Icon } from '../../design/Icon';
import { specSummary, specTitle } from './engine';
import { removePreset, saveSpecs, startPreset, startPresets } from './controls';

export function usePresets(): TimerPreset[] {
  return useLiveQuery(() => db.presets.orderBy('order').toArray(), []) ?? [];
}

function presetSummary(p: TimerPreset): string {
  if (p.items.length === 1) return specSummary(p.items[0]);
  return p.items.map((s) => `${specTitle(s)} ${specSummary(s)}`).join(' / ');
}

function RenameInput({ p, onDone }: { p: TimerPreset; onDone: (via: 'enter' | 'escape' | 'blur') => void }) {
  const [v, setV] = useState(p.name);
  const done = useRef(false);
  const finish = async (via: 'enter' | 'escape' | 'blur') => {
    if (done.current) return;
    done.current = true;
    if (via !== 'escape') await renamePreset(p.id, v);
    onDone(via);
  };
  return (
    <input
      className="input preset__rename"
      autoFocus
      value={v}
      aria-label="保存したタイマーの名前"
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return; // Enter/Escape belong to the IME while composing
        if (e.key === 'Enter') void finish('enter');
        if (e.key === 'Escape') void finish('escape');
      }}
      onBlur={() => void finish('blur')}
    />
  );
}

/**
 * Saved timers: start one with ▶, or tick several and start them all at the same instant.
 * Ticked timers can also be combined into a set (a saved timer that starts several at once).
 */
export function Presets() {
  const presets = usePresets();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  // `busyRef` is the real guard (synchronous, so two clicks in the same tick can't both pass);
  // `busy` state only drives the disabled styling.
  const busyRef = useRef(false);
  const [busy, setBusyState] = useState(false);
  const setBusy = (v: boolean) => {
    busyRef.current = v;
    setBusyState(v);
  };
  const renameBtns = useRef(new Map<string, HTMLButtonElement>());
  const sectionRef = useRef<HTMLElement>(null);
  /** Delete, then focus the neighbor's rename button (or the panel when none remain). */
  const removeAndRefocus = async (p: TimerPreset) => {
    const i = presets.findIndex((x) => x.id === p.id);
    const nb = presets[i + 1] ?? presets[i - 1];
    await removePreset(p);
    requestAnimationFrame(() => ((nb && renameBtns.current.get(nb.id)) || sectionRef.current)?.focus());
  };

  const endRename = (id: string, via: 'enter' | 'escape' | 'blur') => {
    // Only close this preset's editor (a blur may finish after another preset's editor opened).
    setRenaming((cur) => (cur === id ? null : cur));
    if (via !== 'blur') requestAnimationFrame(() => renameBtns.current.get(id)?.focus());
  };

  /** Snapshot + clear the selection before awaiting, and block re-entry while running. */
  const runOnSelection = async (fn: (ps: TimerPreset[]) => Promise<unknown>) => {
    if (busyRef.current) return;
    const snapshot = presets.filter((p) => selected.has(p.id));
    if (!snapshot.length) return;
    setBusy(true);
    setSelected(new Set());
    try {
      await fn(snapshot);
    } finally {
      setBusy(false);
    }
  };

  // Drop selections of presets that no longer exist.
  const ids = useMemo(() => new Set(presets.map((p) => p.id)), [presets]);
  useEffect(() => {
    setSelected((s) => {
      const next = new Set([...s].filter((id) => ids.has(id)));
      return next.size === s.size ? s : next;
    });
  }, [ids]);

  const chosen = presets.filter((p) => selected.has(p.id));
  const chosenCount = chosen.reduce((a, p) => a + p.items.length, 0);
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <section ref={sectionRef} className="card presets" aria-label="保存したタイマー" tabIndex={-1}>
      <h2 className="card__title">
        <Icon name="bookmark" size={14} /> 保存したタイマー <span className="count">{presets.length}</span>
      </h2>
      {presets.length === 0 ? (
        <p className="muted small presets__hint" title="複数にチェックを入れると同時に開始できます">
          タイマーの <Icon name="bookmark" size={12} /> で保存すると、ここからすぐ開始できます。
        </p>
      ) : (
        <ul className="preset-list">
          {presets.map((p) => {
            const isSet = p.items.length > 1;
            const on = selected.has(p.id);
            return (
              <li key={p.id} className={`preset ${on ? 'preset--on' : ''}`}>
                <label className="preset__check">
                  <input type="checkbox" checked={on} onChange={() => toggle(p.id)} aria-label={`${p.name} を選択`} />
                </label>
                <div className="preset__body">
                  {renaming === p.id ? (
                    <RenameInput p={p} onDone={(via) => endRename(p.id, via)} />
                  ) : (
                    <span className="preset__name">
                      {isSet && <Icon name="layers" size={12} title="セット" />}
                      {p.name}
                    </span>
                  )}
                  <span className="preset__sum muted small" title={presetSummary(p)}>
                    {isSet ? `${p.items.length}個・` : ''}
                    {presetSummary(p)}
                  </span>
                </div>
                <button
                  ref={(el) => {
                    if (el) renameBtns.current.set(p.id, el);
                    else renameBtns.current.delete(p.id);
                  }}
                  className="btn btn--ghost btn--icon btn--tiny preset__tool"
                  onClick={() => setRenaming(p.id)}
                  aria-label={`${p.name} の名前を変更`}
                >
                  <Icon name="pencil" size={12} />
                </button>
                <button className="btn btn--ghost btn--icon btn--tiny preset__tool" onClick={() => void removeAndRefocus(p)} aria-label={`${p.name} を削除`}>
                  <Icon name="trash" size={12} />
                </button>
                <button
                  className="btn btn--primary btn--icon preset__play"
                  disabled={busy}
                  onClick={async () => {
                    if (busyRef.current) return;
                    setBusy(true);
                    try {
                      await startPreset(p);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  aria-label={isSet ? `${p.name} の${p.items.length}個を同時に開始` : `${p.name} を開始`}
                  title={isSet ? `${p.items.length}個を同時に開始` : '開始'}
                >
                  <Icon name="play" size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {chosen.length > 0 && (
        <div className="preset-bar" role="toolbar" aria-label="選択したタイマーの操作">
          <button className="btn btn--primary" disabled={busy} onClick={() => runOnSelection(startPresets)}>
            <Icon name="play" size={14} /> {chosenCount}個を同時に開始
          </button>
          {chosenCount > 1 && (
            <button
              className="btn"
              disabled={busy}
              onClick={() => runOnSelection((ps) => saveSpecs(ps.flatMap((p) => p.items)))}
              title="選んだタイマーを、まとめて開始できるセットとして保存"
            >
              <Icon name="layers" size={14} /> セットとして保存
            </button>
          )}
          <button className="btn btn--ghost" onClick={() => setSelected(new Set())}>
            選択解除
          </button>
        </div>
      )}
    </section>
  );
}
