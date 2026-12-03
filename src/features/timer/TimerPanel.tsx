import { useState } from 'react';
import type { Timer } from '../../db/types';
import { Icon } from '../../design/Icon';
import { fmtDuration, fmtElapsed, fmtMinutes, MIN } from '../../lib/time';
import { useUI } from '../../store/ui';
import { Ring } from './Ring';
import { currentStep, displayRemainingMs, elapsedMs, progress } from './engine';
import * as C from './controls';
import { Presets } from './Presets';

export function timeText(t: Timer, now: number) {
  return t.type === 'stopwatch' ? fmtElapsed(elapsedMs(t, now)) : fmtDuration(displayRemainingMs(t, now));
}

/** Caption under a stopped/finished timer, saying what it was (the time shows its length). */
export function doneCaption(t: Timer): string {
  const what =
    t.type === 'countdown' ? `${fmtMinutes((t.steps[0]?.durationMs ?? 0) / MIN)}タイマー` : t.type === 'pomodoro' ? 'ポモドーロ' : t.type === 'interval' ? 'インターバル' : '';
  return what && what !== t.label ? `終了・${what}` : '終了';
}

export function stepTone(t: Timer): 'accent' | 'break' | 'muted' {
  if (t.state === 'done') return 'muted';
  return currentStep(t)?.kind === 'break' ? 'break' : 'accent';
}

export function TimerControls({ t, size = 'md' }: { t: Timer; size?: 'md' | 'lg' }) {
  const big = size === 'lg';
  const isz = big ? 22 : 16;
  return (
    <div className={`tctl ${big ? 'tctl--lg' : ''}`}>
      {t.state !== 'done' ? (
        <button className="btn btn--primary btn--icon" onClick={() => C.togglePause(t)} aria-label={t.state === 'running' ? '一時停止' : '再開'}>
          <Icon name={t.state === 'running' ? 'pause' : 'play'} size={isz} />
        </button>
      ) : (
        <button className="btn btn--icon" onClick={() => C.restartTimer(t.id)} aria-label="もう一度">
          <Icon name="play" size={isz} />
        </button>
      )}
      {t.type === 'stopwatch' && t.state !== 'done' && (
        <button className="btn btn--icon" onClick={() => C.lapTimer(t.id)} aria-label="ラップ">
          <Icon name="lap" size={isz} />
        </button>
      )}
      {t.type !== 'stopwatch' && (
        <button className="btn" onClick={() => C.extendTimer(t.id, 5)} aria-label="5分延長">
          +5分
        </button>
      )}
      {(t.type === 'pomodoro' || t.type === 'interval') && t.state !== 'done' && (
        <button className="btn btn--icon" onClick={() => C.skipStep(t.id)} aria-label="次のステップへ">
          <Icon name="skip" size={isz} />
        </button>
      )}
      {t.state !== 'done' ? (
        <button className="btn btn--icon" onClick={() => C.stopTimer(t.id)} aria-label="停止">
          <Icon name="stop" size={isz} />
        </button>
      ) : (
        <button className="btn btn--icon" onClick={() => C.dismissTimer(t.id)} aria-label="閉じる">
          <Icon name="close" size={isz} />
        </button>
      )}
    </div>
  );
}

function stepInfo(t: Timer) {
  const s = currentStep(t);
  if (t.state === 'done') return doneCaption(t);
  if (!s) return t.state === 'paused' ? '一時停止中' : '計測中';
  return `${s.label}${t.state === 'paused' ? '・一時停止中' : ''}`;
}

function PrimaryCard({ t, now }: { t: Timer; now: number }) {
  const setView = useUI((s) => s.setView);
  return (
    <section className="card primary glass" aria-label="実行中のタイマー">
      <div className="primary__head">
        <span className="eyebrow">{t.state === 'running' ? '実行中' : t.state === 'paused' ? '一時停止' : '終了'}</span>
        <span className="primary__tools">
          <button className="btn btn--ghost btn--icon" onClick={() => C.saveTimers([t])} aria-label="このタイマーを保存" title="このタイマーを保存">
            <Icon name="bookmark" />
          </button>
          <button className="btn btn--ghost btn--icon" onClick={() => setView('focus')} aria-label="Focusモードで開く (F)" title="Focusモード (F)">
            <Icon name="focus" />
          </button>
        </span>
      </div>
      <Ring value={t.type === 'stopwatch' ? 0 : progress(t, now)} tone={stepTone(t)} size={168}>
        <div className="primary__time tnum">{timeText(t, now)}</div>
        <div className="primary__step">{stepInfo(t)}</div>
      </Ring>
      <div className="primary__label" title={t.label}>
        {t.label}
      </div>
      <TimerControls t={t} />
      {t.laps.length > 0 && (
        <ol className="laps tnum">
          {t.laps
            .map((l, i) => ({ l, i, d: l - (t.laps[i - 1] ?? 0) }))
            .reverse()
            .slice(0, 5)
            .map(({ l, i, d }) => (
              <li key={i}>
                <span>#{i + 1}</span>
                <span>{fmtElapsed(d)}</span>
                <span className="muted">{fmtElapsed(l)}</span>
              </li>
            ))}
        </ol>
      )}
    </section>
  );
}

function MiniTimer({ t, now, onSelect }: { t: Timer; now: number; onSelect: () => void }) {
  const p = t.type === 'stopwatch' ? 0 : progress(t, now);
  return (
    <li className={`mini mini--${t.state}`}>
      <button className="mini__main" onClick={onSelect} aria-label={`${t.label} を主表示にする`}>
        <span className="mini__label">
          {t.label}
          {t.state === 'done' && <span className="muted"> ・終了</span>}
        </span>
        <span className="mini__time tnum">{timeText(t, now)}</span>
        <span className="mini__bar" aria-hidden="true">
          <span className={`mini__fill mini__fill--${stepTone(t)}`} style={{ width: `${(1 - p) * 100}%` }} />
        </span>
      </button>
      <div className="mini__row">
        <TimerControls t={t} />
        <button className="btn btn--ghost btn--icon" onClick={() => C.saveTimers([t])} aria-label={`${t.label} を保存`} title="保存">
          <Icon name="bookmark" size={14} />
        </button>
      </div>
    </li>
  );
}

function NewTimer() {
  const [mode, setMode] = useState<'none' | 'custom' | 'interval'>('none');
  const [min, setMin] = useState(10);
  const [label, setLabel] = useState('');
  const [work, setWork] = useState(40);
  const [rest, setRest] = useState(20);
  const [rounds, setRounds] = useState(8);

  return (
    <section className="card" aria-label="新しいタイマー">
      <h2 className="card__title">新しいタイマー</h2>
      <div className="chips">
        <button className="chip chip--accent" onClick={() => C.startPomodoro()}>
          🍅 ポモドーロ
        </button>
        {[5, 15, 25, 50].map((m) => (
          <button key={m} className="chip" onClick={() => C.startCountdown('', m)}>
            {m}分
          </button>
        ))}
        <button className="chip" onClick={() => C.startStopwatch()}>
          ⏱ ストップウォッチ
        </button>
        <button className={`chip ${mode === 'custom' ? 'chip--on' : ''}`} onClick={() => setMode(mode === 'custom' ? 'none' : 'custom')} aria-expanded={mode === 'custom'}>
          カスタム…
        </button>
        <button className={`chip ${mode === 'interval' ? 'chip--on' : ''}`} onClick={() => setMode(mode === 'interval' ? 'none' : 'interval')} aria-expanded={mode === 'interval'}>
          インターバル…
        </button>
      </div>
      {mode === 'custom' && (
        <form
          className="form-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (min > 0) void C.startCountdown(label.trim(), min);
            setMode('none');
            setLabel('');
          }}
        >
          <input className="input" placeholder="ラベル(任意)" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="ラベル" />
          <label className="num">
            <input className="input tnum" type="number" required min={1} max={1440} step={1} value={min} onChange={(e) => setMin(Number(e.target.value))} aria-label="分" />
            分
          </label>
          <button className="btn btn--primary">開始</button>
          <button
            type="button"
            className="btn"
            title="開始せずに「保存したタイマー」へ登録"
            onClick={(e) => {
              // type="button" bypasses form validation: run it explicitly and keep the form open if invalid.
              if (!e.currentTarget.form?.reportValidity()) return;
              void C.saveSpecs([{ type: 'countdown', label: label.trim(), minutes: min }]);
              setMode('none');
              setLabel('');
            }}
          >
            <Icon name="bookmark" size={14} /> 保存
          </button>
        </form>
      )}
      {mode === 'interval' && (
        <form
          className="form-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (work > 0 && rounds > 0) void C.startInterval(label.trim(), work, Math.max(0, rest), rounds);
            setMode('none');
            setLabel('');
          }}
        >
          <input className="input" placeholder="ラベル(任意)" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="ラベル" />
          <label className="num">
            ワーク
            <input className="input tnum" type="number" required min={1} max={3600} step={1} value={work} onChange={(e) => setWork(Number(e.target.value))} />秒
          </label>
          <label className="num">
            レスト
            <input className="input tnum" type="number" required min={0} max={3600} step={1} value={rest} onChange={(e) => setRest(Number(e.target.value))} />秒
          </label>
          <label className="num">
            ×
            <input className="input tnum" type="number" required min={1} max={99} step={1} value={rounds} onChange={(e) => setRounds(Number(e.target.value))} aria-label="回数" />
          </label>
          <button className="btn btn--primary">開始</button>
          <button
            type="button"
            className="btn"
            title="開始せずに「保存したタイマー」へ登録"
            onClick={(e) => {
              if (!e.currentTarget.form?.reportValidity()) return;
              void C.saveSpecs([{ type: 'interval', label: label.trim(), workSec: work, restSec: rest, rounds }]);
              setMode('none');
              setLabel('');
            }}
          >
            <Icon name="bookmark" size={14} /> 保存
          </button>
        </form>
      )}
    </section>
  );
}

export function TimerPanel({ timers, now }: { timers: Timer[]; now: number }) {
  const focusId = useUI((s) => s.focusTimerId);
  const setFocus = useUI((s) => s.setFocusTimer);
  const primary = C.primaryTimer(timers, focusId);
  const others = timers.filter((t) => t.id !== primary?.id);
  const active = timers.filter((t) => t.state !== 'done');

  return (
    <div className="timer-panel">
      {primary ? (
        <PrimaryCard t={primary} now={now} />
      ) : (
        <section className="card empty">
          <Icon name="timer" size={28} />
          <p>タイマーは動いていません。</p>
          <p className="muted small">タイムラインの予定やInboxのタスクから ▶ で開始すると、実績が記録されます。</p>
        </section>
      )}
      {others.length > 0 && (
        <section className="card">
          <h2 className="card__title">
            並列タイマー <span className="count">{others.length}</span>
            {active.length > 1 && (
              <button
                className="btn btn--ghost btn--small card__action"
                onClick={() => C.saveTimers(active)}
                title={`動いている${active.length}個のタイマーを、まとめて開始できるセットとして保存`}
              >
                <Icon name="layers" size={14} /> {active.length}個をセットで保存
              </button>
            )}
          </h2>
          <ul className="minis">
            {others.map((t) => (
              <MiniTimer key={t.id} t={t} now={now} onSelect={() => setFocus(t.id)} />
            ))}
          </ul>
        </section>
      )}
      <Presets />
      <NewTimer />
    </div>
  );
}
