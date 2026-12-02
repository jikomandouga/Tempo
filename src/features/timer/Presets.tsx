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

function RenameInput({ p, onDone }: { p: TimerPreset; onDone: () => void }) {
  const [v, setV] = useState(p.name);
  const done = useRef(false);
  const finish = async (save: boolean) => {
    if (done.current) return;
    done.current = true;
    if (save) await renamePreset(p.id, v);
    onDone();
  };
  return (
    <input
      className="input preset__rename"
      autoFocus
      value={v}
      aria-label="保存したタイマーの名前"
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) void finish(true);
        if (e.key === 'Escape') void finish(false);
      }}
      onBlur={() => void finish(true)}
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
    <section className="card presets" aria-label="保存したタイマー">
      <h2 className="card__title">
        <Icon name="bookmark" size={14} /> 保存したタイマー <span className="count">{presets.length}</span>
      </h2>
      {presets.length === 0 ? (
        <p className="muted small">
          よく使うタイマーは、実行中のタイマーの <Icon name="bookmark" size={12} /> や「新しいタイマー」の「保存」で登録できます。複数にチェックを入れると同時に開始できます。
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
                    <RenameInput p={p} onDone={() => setRenaming(null)} />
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
                <button className="btn btn--ghost btn--icon btn--tiny preset__tool" onClick={() => setRenaming(p.id)} aria-label={`${p.name} の名前を変更`}>
                  <Icon name="pencil" size={12} />
                </button>
                <button className="btn btn--ghost btn--icon btn--tiny preset__tool" onClick={() => removePreset(p)} aria-label={`${p.name} を削除`}>
                  <Icon name="trash" size={12} />
                </button>
                <button
                  className="btn btn--primary btn--icon preset__play"
                  onClick={() => startPreset(p)}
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
          <button
            className="btn btn--primary"
            onClick={async () => {
              await startPresets(chosen);
              setSelected(new Set());
            }}
          >
            <Icon name="play" size={14} /> {chosenCount}個を同時に開始
          </button>
          {chosenCount > 1 && (
            <button
              className="btn"
              onClick={async () => {
                await saveSpecs(chosen.flatMap((p) => p.items));
                setSelected(new Set());
              }}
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
