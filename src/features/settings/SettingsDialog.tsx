import { useEffect, useRef, useState } from 'react';
import { updateSettings, useSettings } from '../../db/settings';
import type { Settings } from '../../db/types';
import { notifyPermission, requestNotifyPermission } from '../../adapters/notify';
import { playAlarm, setVolume, unlockAudio } from '../../adapters/audio';
import { Icon } from '../../design/Icon';
import { useUI } from '../../store/ui';

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} role="radio" aria-checked={value === v} className={`seg__opt ${value === v ? 'is-on' : ''}`} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

const toHHMM = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fromHHMM = (s: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

export function SettingsDialog() {
  const open = useUI((s) => s.settingsOpen);
  const setOpen = useUI((s) => s.setSettings);
  const s = useSettings();
  const ref = useRef<HTMLDialogElement>(null);
  const [perm, setPerm] = useState(notifyPermission());

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const pomo = (patch: Partial<Settings['pomodoro']>) => updateSettings({ pomodoro: { ...s.pomodoro, ...patch } });

  return (
    <dialog ref={ref} className="settings glass" onClose={() => setOpen(false)} aria-label="設定">
      <header className="settings__head">
        <h2>設定</h2>
        <button className="btn btn--ghost btn--icon" onClick={() => setOpen(false)} aria-label="閉じる">
          <Icon name="close" />
        </button>
      </header>

      <section>
        <h3>表示</h3>
        <div className="field">
          <span>テーマ</span>
          <Seg label="テーマ" value={s.theme} onChange={(theme) => updateSettings({ theme })} options={[['system', 'システム'], ['light', 'ライト'], ['dark', 'ダーク']]} />
        </div>
        <div className="field">
          <span>密度</span>
          <Seg label="密度" value={s.density} onChange={(density) => updateSettings({ density })} options={[['normal', '標準'], ['compact', 'コンパクト']]} />
        </div>
        <div className="field">
          <span>アニメーション</span>
          <Seg
            label="アニメーション"
            value={s.reducedMotion}
            onChange={(reducedMotion) => updateSettings({ reducedMotion })}
            options={[['system', 'システム'], ['off', 'あり'], ['on', '減らす']]}
          />
        </div>
      </section>

      <section>
        <h3>ポモドーロ</h3>
        <div className="grid4">
          {(
            [
              ['workMin', '作業(分)'],
              ['shortMin', '短い休憩'],
              ['longMin', '長い休憩'],
              ['setsBeforeLong', 'セット数'],
            ] as const
          ).map(([k, l]) => (
            <label key={k} className="num-field">
              <span>{l}</span>
              <input
                className="input tnum"
                type="number"
                min={1}
                max={k === 'setsBeforeLong' ? 12 : 240}
                value={s.pomodoro[k]}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (v > 0) void pomo({ [k]: v });
                }}
              />
            </label>
          ))}
        </div>
        <label className="check-field">
          <input type="checkbox" checked={s.pomodoro.autoAdvance} onChange={(e) => pomo({ autoAdvance: e.target.checked })} />
          次のステップへ自動で進む
        </label>
      </section>

      <section>
        <h3>通知と音</h3>
        <div className="field">
          <span>音量</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={s.volume}
            aria-label="アラーム音量"
            onChange={(e) => {
              const v = Number(e.target.value);
              setVolume(v);
              void updateSettings({ volume: v });
            }}
          />
          <button
            className="btn"
            onClick={() => {
              unlockAudio();
              playAlarm('end');
            }}
          >
            <Icon name="sound" size={14} /> テスト
          </button>
        </div>
        <div className="field">
          <span>OS通知</span>
          {perm === 'granted' ? (
            <span className="ok">許可済み</span>
          ) : perm === 'denied' ? (
            <span className="muted small">ブロックされています(ブラウザのサイト設定から変更できます)</span>
          ) : perm === 'unsupported' ? (
            <span className="muted small">このブラウザは未対応です</span>
          ) : (
            <button className="btn" onClick={async () => setPerm(await requestNotifyPermission())}>
              通知を許可
            </button>
          )}
        </div>
        <p className="note small">
          ⚠ Webアプリのため、<strong>タブやブラウザを閉じるとアラームは鳴りません</strong>。アプリとしてインストールするか、タブをピン留めしてお使いください。
        </p>
      </section>

      <section>
        <h3>おまかせ配置</h3>
        <p className="muted small">自動配置は、この時間帯と曜日の空き時間だけを使います。</p>
        <div className="field">
          <span>作業時間</span>
          <span className="time-range">
            <input
              className="input tnum"
              type="time"
              step={900}
              aria-label="作業の開始時刻"
              value={toHHMM(s.workHours.fromMin)}
              onChange={(e) => {
                const v = fromHHMM(e.target.value);
                if (v != null && v < s.workHours.toMin) void updateSettings({ workHours: { ...s.workHours, fromMin: v } });
              }}
            />
            〜
            <input
              className="input tnum"
              type="time"
              step={900}
              aria-label="作業の終了時刻"
              value={toHHMM(s.workHours.toMin)}
              onChange={(e) => {
                const v = fromHHMM(e.target.value);
                if (v != null && v > s.workHours.fromMin) void updateSettings({ workHours: { ...s.workHours, toMin: v } });
              }}
            />
          </span>
        </div>
        <div className="field">
          <span>曜日</span>
          <div className="seg" role="group" aria-label="作業する曜日">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => {
              const on = s.workHours.days.includes(d);
              return (
                <button
                  key={d}
                  className={`seg__opt ${on ? 'is-on' : ''}`}
                  aria-pressed={on}
                  onClick={() => {
                    const days = on ? s.workHours.days.filter((x) => x !== d) : [...s.workHours.days, d];
                    if (days.length) void updateSettings({ workHours: { ...s.workHours, days } });
                  }}
                >
                  {'日月火水木金土'[d]}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section>
        <h3>1日の始まり</h3>
        <label className="num-field">
          <span>タイムラインを開く時刻(過去・未来の日)</span>
          <input
            className="input tnum"
            type="number"
            min={0}
            max={23}
            value={s.dayStartHour}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (v >= 0 && v <= 23) void updateSettings({ dayStartHour: v });
            }}
          />
        </label>
      </section>
    </dialog>
  );
}
