import { useEffect, useRef, useState } from 'react';
import type { Timer } from '../../db/types';
import { Icon } from '../../design/Icon';
import { fmtDuration, fmtElapsed, MIN, parseTimeInput } from '../../lib/time';
import { useUI } from '../../store/ui';
import { Ring } from './Ring';
import { currentStep, displayRemainingMs, elapsedMs, minutesText, progress } from './engine';
import * as C from './controls';
import { Presets } from './Presets';
import { useSettings } from '../../db/settings';
import { isPlay, startOvertime, startPlay } from '../pet/play';

export function timeText(t: Timer, now: number) {
  // A stopped game timer shows how long it ran (it is never restarted with its old length).
  if (t.type === 'stopwatch' || (isPlay(t) && t.state === 'done' && t.reset)) return fmtElapsed(elapsedMs(t, now));
  return fmtDuration(displayRemainingMs(t, now));
}

/** 「終了」 for a timer that ran out (shows 0:00); 「リセット」 for one the user stopped. */
export function doneWord(t: Timer): string {
  return t.reset ? 'リセット' : '終了';
}

/** Caption under a stopped/finished timer. A reset one also says what it is (the time shows its length). */
export function doneCaption(t: Timer): string {
  if (!t.reset) return '終了';
  if (isPlay(t)) return 'リセット';
  const what =
    t.type === 'countdown' ? `${minutesText((t.steps[0]?.durationMs ?? 0) / MIN)}タイマー` : t.type === 'pomodoro' ? 'ポモドーロ' : t.type === 'interval' ? 'インターバル' : '';
  return what && what !== t.label ? `リセット・${what}` : 'リセット';
}

export function stepTone(t: Timer): 'accent' | 'break' | 'muted' {
  if (t.state === 'done') return 'muted';
  return currentStep(t)?.kind === 'break' ? 'break' : 'accent';
}

/** Whether the user can type a new time for this timer (see engine.setTime). */
export function timeEditable(t: Timer): boolean {
  return !isPlay(t) && t.type !== 'stopwatch' && (t.state !== 'done' || t.type === 'countdown');
}

/** The time display; click it (or Enter) to type a new time such as 「10」 or 「12:30」. */
export function TimeEdit({ t, now, className }: { t: Timer; now: number; className: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const done = useRef(false);
  const initial = useRef('');
  const btnRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  // Enter/Esc end editing from the keyboard: give focus back to the time button.
  useEffect(() => {
    if (draft === null && refocus.current) {
      refocus.current = false;
      btnRef.current?.focus();
    }
  }, [draft]);
  const text = timeText(t, now);
  if (!timeEditable(t)) return <div className={className}>{text}</div>;
  if (draft === null) {
    return (
      <button
        ref={btnRef}
        type="button"
        className={`${className} timeedit`}
        onClick={() => {
          done.current = false;
          initial.current = fmtDuration(displayRemainingMs(t, Date.now()));
          setDraft(initial.current);
        }}
        aria-label={`${t.label} の時間 ${text}。クリックで変更`}
        title="クリックで時間を変更"
      >
        {text}
      </button>
    );
  }
  const commit = () => {
    if (done.current) return;
    done.current = true;
    // Untouched (click, then away) leaves a running timer alone instead of snapping it back.
    const ms = draft.trim() === initial.current ? null : parseTimeInput(draft);
    if (ms != null && ms > 0) void C.setTimerTime(t.id, ms);
    setDraft(null);
  };
  return (
    <input
      className={`${className} timeedit timeedit--input`}
      value={draft}
      autoFocus
      aria-label="時間を入力(分、または 分:秒)。Enterで確定、Escで取り消し"
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          // Without this the Enter would also press the button that gets focus back.
          e.preventDefault();
          refocus.current = true;
          commit(); // IME: Enter confirms the conversion first
        }
        if (e.key === 'Escape') {
          refocus.current = true;
          done.current = true;
          setDraft(null);
        }
        e.stopPropagation(); // keep app shortcuts (F, W, N…) out of the field
      }}
    />
  );
}

/** The timer's name; click it to rename (empty = back to the automatic name). */
export function LabelEdit({ t, className, as: Tag = 'div' }: { t: Timer; className: string; as?: 'div' | 'span' | 'h1' }) {
  const [draft, setDraft] = useState<string | null>(null);
  const done = useRef(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (draft === null && refocus.current) {
      refocus.current = false;
      btnRef.current?.focus();
    }
  }, [draft]);
  if (draft === null) {
    return (
      <Tag className={className} title={t.label}>
        <button
          ref={btnRef}
          type="button"
          className="labeledit"
          onClick={() => {
            done.current = false;
            setDraft(t.label);
          }}
          aria-label={`${t.label}。クリックで名前を変更`}
        >
          {t.label}
        </button>
      </Tag>
    );
  }
  const commit = () => {
    if (done.current) return;
    done.current = true;
    if (draft.trim() !== t.label) void C.renameTimer(t.id, draft);
    setDraft(null);
  };
  return (
    <Tag className={className}>
      <input
        className="labeledit labeledit--input"
        value={draft}
        autoFocus
        maxLength={80}
        aria-label="タイマーの名前。Enterで確定、Escで取り消し(空にすると自動の名前)"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            refocus.current = true;
            commit();
          }
          if (e.key === 'Escape') {
            refocus.current = true;
            done.current = true;
            setDraft(null);
          }
          e.stopPropagation();
        }}
      />
    </Tag>
  );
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
      ) : isPlay(t) ? (
        // Game time is never restarted with its old length; after it ran out, going on is recorded as overtime.
        !t.reset && (
          <button className="btn" onClick={() => void startOvertime()} aria-label="ゲームを延長(超過として記録)" title="ここからは超過として記録します">
            延長
          </button>
        )
      ) : (
        <button className="btn btn--icon" onClick={() => C.restartTimer(t.id)} aria-label={t.reset ? '開始' : 'もう一度'}>
          <Icon name="play" size={isz} />
        </button>
      )}
      {t.type === 'stopwatch' && t.state !== 'done' && (
        <button className="btn btn--icon" onClick={() => C.lapTimer(t.id)} aria-label="ラップ">
          <Icon name="lap" size={isz} />
        </button>
      )}
      {t.type !== 'stopwatch' && !isPlay(t) && !(t.reset && t.type !== 'countdown') && (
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
        <button className="btn btn--icon" onClick={() => C.stopTimer(t.id)} aria-label="リセット" title="リセット(ここまでの時間は記録)">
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

/** A stopwatch's latest laps (newest first). */
export function LapList({ laps, max = 5 }: { laps: number[]; max?: number }) {
  if (!laps.length) return null;
  return (
    <ol className="laps tnum" aria-label="ラップ">
      {laps
        .map((l, i) => ({ l, i, d: l - (laps[i - 1] ?? 0) }))
        .reverse()
        .slice(0, max)
        .map(({ l, i, d }) => (
          <li key={i}>
            <span>#{i + 1}</span>
            <span>{fmtElapsed(d)}</span>
            <span className="muted">{fmtElapsed(l)}</span>
          </li>
        ))}
    </ol>
  );
}

export function stepInfo(t: Timer) {
  const s = currentStep(t);
  if (t.state === 'done') return doneCaption(t);
  if (isPlay(t)) return `${t.type === 'stopwatch' ? '超過を記録中' : '今日のゲーム残り'}${t.state === 'paused' ? '・一時停止中' : ''}`;
  if (!s) return t.state === 'paused' ? '一時停止中' : '計測中';
  return `${s.label}${t.state === 'paused' ? '・一時停止中' : ''}`;
}

function PrimaryCard({ t, now }: { t: Timer; now: number }) {
  const setView = useUI((s) => s.setView);
  const setFocus = useUI((s) => s.setFocusTimer);
  return (
    <section className="card primary glass" aria-label="大きく表示中のタイマー">
      <div className="primary__head">
        <span className="eyebrow">{t.state === 'running' ? '実行中' : t.state === 'paused' ? '一時停止' : doneWord(t)}</span>
        <span className="primary__tools">
          {!isPlay(t) && (
            <button className="btn btn--ghost btn--icon" onClick={() => C.saveTimers([t])} aria-label="このタイマーを保存" title="このタイマーを保存">
              <Icon name="bookmark" />
            </button>
          )}
          <button className="btn btn--ghost btn--icon" onClick={() => setView('focus')} aria-label="Focusモードで開く (F)" title="Focusモード (F)">
            <Icon name="focus" />
          </button>
          <button className="btn btn--ghost btn--icon" onClick={() => setFocus(undefined)} aria-label="小さく表示(並列タイマーに戻す)" title="小さく表示">
            <Icon name="shrink" />
          </button>
        </span>
      </div>
      <Ring value={t.type === 'stopwatch' ? 0 : progress(t, now)} tone={stepTone(t)} size={168}>
        <TimeEdit t={t} now={now} className="primary__time tnum" />
        <div className="primary__step">{stepInfo(t)}</div>
      </Ring>
      <LabelEdit t={t} className="primary__label" />
      <TimerControls t={t} />
      <LapList laps={t.laps} />
    </section>
  );
}

function MiniTimer({ t, now, isBig, onToggleBig }: { t: Timer; now: number; isBig: boolean; onToggleBig: () => void }) {
  const p = t.type === 'stopwatch' ? 0 : progress(t, now);
  return (
    <li className={`mini mini--${t.state}${isBig ? ' is-big' : ''}`} aria-label={t.label}>
      <div className="mini__main">
        <span className="mini__label">
          <LabelEdit t={t} as="span" className="mini__name" />
          {isPlay(t) && <span className="mini__badge mini__badge--play">🎮 ゲーム</span>}
          {t.state === 'done' && <span className="muted"> ・{doneWord(t)}</span>}
          {isBig && <span className="mini__badge">大きく表示中</span>}
        </span>
        <TimeEdit t={t} now={now} className="mini__time tnum" />
        <span className="mini__bar" aria-hidden="true">
          <span className={`mini__fill mini__fill--${stepTone(t)}`} style={{ width: `${(1 - p) * 100}%` }} />
        </span>
      </div>
      <div className="mini__row">
        <TimerControls t={t} />
        {!isPlay(t) && (
          <button className="btn btn--ghost btn--icon" onClick={() => C.saveTimers([t])} aria-label={`${t.label} を保存`} title="保存">
            <Icon name="bookmark" size={14} />
          </button>
        )}
        <button
          className={`btn btn--ghost btn--icon${isBig ? ' is-on' : ''}`}
          onClick={onToggleBig}
          aria-pressed={isBig}
          aria-label={isBig ? `${t.label} を小さく表示` : `${t.label} を大きく表示`}
          title={isBig ? '小さく表示' : '大きく表示'}
        >
          <Icon name={isBig ? 'shrink' : 'expand'} size={14} />
        </button>
      </div>
    </li>
  );
}

function NewTimer({ play }: { play?: Timer }) {
  const petOn = useSettings().pet.enabled;
  const [mode, setMode] = useState<'none' | 'custom' | 'interval'>('none');
  // Number fields keep the typed text, so they can be cleared and retyped; the form's
  // required/min/max validation runs before anything is started or saved.
  const [minText, setMin] = useState('10');
  const [label, setLabel] = useState('');
  const [workText, setWork] = useState('40');
  const [restText, setRest] = useState('20');
  const [roundsText, setRounds] = useState('8');
  const min = Math.round(Number(minText));
  const work = Math.round(Number(workText));
  const rest = Math.round(Number(restText));
  const rounds = Math.round(Number(roundsText));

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
        {petOn && (
          <button className="chip chip--play" onClick={() => void startPlay()} title="今日のゲーム時間の残りを計ります(集中時間には入りません)">
            {play?.state === 'running' ? '🎮 ゲームを一時停止' : play?.state === 'paused' ? '🎮 ゲームを再開' : '🎮 ゲーム'}
          </button>
        )}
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
            <input className="input tnum" type="number" required min={1} max={1440} step={1} value={minText} onChange={(e) => setMin(e.target.value)} aria-label="分" />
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
            <input className="input tnum" type="number" required min={1} max={3600} step={1} value={workText} onChange={(e) => setWork(e.target.value)} />秒
          </label>
          <label className="num">
            レスト
            <input className="input tnum" type="number" required min={0} max={3600} step={1} value={restText} onChange={(e) => setRest(e.target.value)} />秒
          </label>
          <label className="num">
            ×
            <input className="input tnum" type="number" required min={1} max={99} step={1} value={roundsText} onChange={(e) => setRounds(e.target.value)} aria-label="回数" />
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
  // New timers join the parallel list; one is shown large only when the user asks for it.
  const big = timers.find((t) => t.id === focusId);
  // The list always holds every timer; the large card is an extra view of one of them.
  const active = timers.filter((t) => t.state !== 'done');
  // Game timers are not saved (their length is whatever was left of the day).
  const savable = active.filter((t) => !isPlay(t));
  const play = active.find(isPlay);

  return (
    <div className="timer-panel">
      {big && <PrimaryCard t={big} now={now} />}
      {timers.length === 0 && (
        <section className="card empty">
          <Icon name="timer" size={28} />
          <p>タイマーは動いていません。</p>
          <p className="muted small">タイムラインの予定やInboxのタスクから ▶ で開始すると、実績が記録されます。</p>
        </section>
      )}
      {timers.length > 0 && (
        <section className="card" aria-label="並列タイマー">
          <h2 className="card__title">
            並列タイマー <span className="count">{timers.length}</span>
            {savable.length > 1 && (
              <button
                className="btn btn--ghost btn--small card__action"
                onClick={() => C.saveTimers(savable)}
                title={`動いている${savable.length}個のタイマーを、まとめて開始できるセットとして保存`}
              >
                <Icon name="layers" size={14} /> {savable.length}個をセットで保存
              </button>
            )}
          </h2>
          <ul className="minis">
            {timers.map((t) => (
              <MiniTimer key={t.id} t={t} now={now} isBig={t.id === big?.id} onToggleBig={() => setFocus(t.id === big?.id ? undefined : t.id)} />
            ))}
          </ul>
        </section>
      )}
      <Presets />
      <NewTimer play={play} />
    </div>
  );
}
