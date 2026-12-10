import { useEffect, useState } from 'react';
import type { Timer } from '../../db/types';
import { Icon } from '../../design/Icon';
import { useUI } from '../../store/ui';
import { Ring } from '../timer/Ring';
import { currentStep, progress } from '../timer/engine';
import { dismissTimer, primaryTimer, startPomodoro, togglePause } from '../timer/controls';
import { Presets, usePresets } from '../timer/Presets';
import { LabelEdit, LapList, stepInfo, stepTone, TimeEdit, timeText, TimerControls } from '../timer/TimerPanel';
import { usePet } from '../pet/usePet';
import { PetSprite } from '../pet/PetSprite';
import { isPlay } from '../pet/play';
import { currentWork } from '../pet/work';

/** The pet keeps you company while you work, working hard itself. Not during games or breaks. */
function FocusPet({ t }: { t: Timer }) {
  const pet = usePet();
  if (!pet || t.state === 'done' || isPlay(t) || currentStep(t)?.kind === 'break') return null;
  return <WorkingPet pet={pet} />;
}

/** One work loop at a time; another one (never the same) takes over every 20–45 s, even across remounts. */
function WorkingPet({ pet }: { pet: NonNullable<ReturnType<typeof usePet>> }) {
  const [work, setWork] = useState(() => currentWork(Date.now()));
  useEffect(() => {
    const id = window.setTimeout(() => setWork(currentWork(Math.max(Date.now(), work.until))), Math.max(0, work.until - Date.now()));
    return () => window.clearTimeout(id);
  }, [work]);
  const anim = work.anim;
  return (
    <p className="focus__pet small muted">
      <PetSprite kind={pet.settings.kind} skin={pet.skin} stage={pet.state.stage} mood={pet.state.mood} pose="focus" work={anim} size={64} />
      <span>{pet.name}もいっしょにがんばっています</span>
    </p>
  );
}

/** Screen Wake Lock, re-acquired when the tab becomes visible again. */
function useWakeLock(enabled: boolean) {
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!enabled || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      try {
        lock = await navigator.wakeLock.request('screen');
        if (cancelled) {
          void lock.release();
          return;
        }
        setActive(true);
        lock.addEventListener('release', () => setActive(false));
      } catch {
        setActive(false);
      }
    };
    const onVis = () => document.visibilityState === 'visible' && void acquire();
    void acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      void lock?.release();
    };
  }, [enabled]);
  return active;
}

function useViewportWidth() {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const h = () => setW(window.innerWidth);
    window.addEventListener('resize', h);
    return () => window.removeEventListener('resize', h);
  }, []);
  return w;
}

const SIDE_KEY = 'tempo.focusSide';
/** The viewer's explicit choice, or null when they never toggled the panel. */
const readSide = (): boolean | null => {
  try {
    const v = localStorage.getItem(SIDE_KEY);
    return v === null ? null : v !== '0';
  } catch {
    return null;
  }
};


/** Fullscreen for Focus (DESIGN.md 2.1); follows changes made by the browser (e.g. Esc). */
function useFullscreen() {
  const [on, setOn] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement);
  useEffect(() => {
    const h = () => setOn(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', h);
    return () => {
      document.removeEventListener('fullscreenchange', h);
      // Leaving Focus also leaves fullscreen.
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, []);
  const supported = typeof document !== 'undefined' && !!document.fullscreenEnabled;
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  };
  return { on, supported, toggle };
}
/** A compact ring card for each timer (the centered one included, marked); click to bring it to the center. */
function OrbitTimer({ t, now, index, isCenter, onFocus, onDismiss }: { t: Timer; now: number; index: number; isCenter: boolean; onFocus: () => void; onDismiss: () => void }) {
  const done = t.state === 'done';
  return (
    <li className={`orbit orbit--${t.state}${isCenter ? ' is-center' : ''}`} data-orbit={t.id}>
      <button
        className="orbit__main"
        onClick={onFocus}
        aria-current={isCenter || undefined}
        aria-label={isCenter ? `${t.label}(${timeText(t, now)})中央に表示中` : `${t.label}(${timeText(t, now)})を中央に表示`}
        title={isCenter ? '中央に表示中' : index < 9 ? `中央に表示 (${index + 1})` : '中央に表示'}
      >
        <Ring value={t.type === 'stopwatch' ? 0 : progress(t, now)} tone={stepTone(t)} size={76} stroke={5}>
          <span className="orbit__time tnum">{timeText(t, now).replace(/\.\d$/, '')}</span>
        </Ring>
        <span className="orbit__label">{t.label}</span>
        {isCenter && <span className="mini__badge orbit__badge">中央</span>}
      </button>
      <div className="orbit__tools">
        {done ? (
          <button className="btn btn--ghost btn--icon btn--tiny" onClick={onDismiss} aria-label={`${t.label} を閉じる`}>
            <Icon name="close" size={12} />
          </button>
        ) : (
          <button className="btn btn--ghost btn--icon btn--tiny" onClick={() => togglePause(t)} aria-label={t.state === 'running' ? `${t.label} を一時停止` : `${t.label} を再開`}>
            <Icon name={t.state === 'running' ? 'pause' : 'play'} size={12} />
          </button>
        )}
      </div>
    </li>
  );
}

export function Focus({ timers, now }: { timers: Timer[]; now: number }) {
  const focusId = useUI((s) => s.focusTimerId);
  const setFocusTimer = useUI((s) => s.setFocusTimer);
  const setView = useUI((s) => s.setView);
  const [keepAwake, setKeepAwake] = useState(false);
  const [sidePref, setSidePref] = useState(readSide);
  const presets = usePresets();
  // Without a choice, the panel opens only when there is something in it.
  const sideOpen = sidePref ?? presets.length > 0;
  const awake = useWakeLock(keepAwake);
  const fs = useFullscreen();
  const vw = useViewportWidth();
  const t = primaryTimer(timers, focusId);
  const tid = t?.id;
  // Like Today's parallel list, every timer is listed; the centered one is marked.
  const showList = timers.length > 1;
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;

  /** After the focused element unmounts, move focus somewhere sensible (not <body>). */
  const focusSoon = (selector: string) =>
    requestAnimationFrame(() => (document.querySelector(selector) as HTMLElement | null)?.focus());

  const centerTimer = (id: string) => {
    setFocusTimer(id);
    focusSoon('.focus__center .tctl button');
  };

  const dismissOrbit = (id: string) => {
    const rest = timers.filter((x) => x.id !== tid);
    const i = rest.findIndex((x) => x.id === id);
    const neighbor = rest[i + 1] ?? rest[i - 1];
    void dismissTimer(id);
    focusSoon(neighbor ? `[data-orbit="${neighbor.id}"] .orbit__main` : '.focus__center .tctl button');
  };

  const toggleSide = () => {
    const next = !sideOpen;
    try {
      localStorage.setItem(SIDE_KEY, next ? '1' : '0');
    } catch {
      /* per-viewer convenience only */
    }
    setSidePref(next);
  };

  // ←/→ cycle the centered timer, 1–9 pick a timer by its place in the list.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (useUI.getState().paletteOpen || useUI.getState().settingsOpen || useUI.getState().shutdownOpen || useUI.getState().petOpen) return;
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && timers.length > 1) {
        e.preventDefault();
        const i = Math.max(0, timers.findIndex((x) => x.id === tid));
        const next = timers[(i + (e.key === 'ArrowRight' ? 1 : -1) + timers.length) % timers.length];
        setFocusTimer(next.id);
      } else if (/^[1-9]$/.test(e.key)) {
        const pick = timers[Number(e.key) - 1];
        if (pick) {
          e.preventDefault();
          setFocusTimer(pick.id);
        }
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [timers, tid, setFocusTimer]);

  const wide = vw >= 1000;
  const ringSize = Math.max(200, Math.min(showList ? 300 : 360, vw - (wide && sideOpen ? 420 : 48)));

  return (
    <main className={`focus ${sideOpen ? 'focus--side' : ''}`} aria-label="Focusモード">
      <div className="focus__main">
        <div className="focus__bar">
          <button className="btn btn--ghost" onClick={() => setView('today')}>
            <Icon name="chevL" /> Today に戻る <kbd>Esc</kbd>
          </button>
          <span className="focus__bar-tools">
            {fs.supported && (
              <button className="btn btn--ghost" onClick={fs.toggle} title={fs.on ? '全画面を終了' : '全画面で表示'}>
                <Icon name={fs.on ? 'shrink' : 'expand'} size={16} /> {fs.on ? '全画面を終了' : '全画面'}
              </button>
            )}
            <button className={`btn btn--ghost ${sideOpen ? 'is-on' : ''}`} onClick={toggleSide} aria-pressed={sideOpen} aria-controls="focus-side">
              <Icon name="bookmark" size={16} /> 保存したタイマー
            </button>
          </span>
        </div>

        {t ? (
          <div className="focus__center">
            <Ring value={t.type === 'stopwatch' ? 0 : progress(t, now)} tone={stepTone(t)} size={ringSize} stroke={14}>
              <TimeEdit t={t} now={now} className="focus__time tnum" />
              <div className="focus__step">{stepInfo(t)}</div>
            </Ring>
            <LabelEdit t={t} as="h1" className="focus__label" />
            <TimerControls t={t} size="lg" />
            <FocusPet t={t} />
            <LapList laps={t.laps} />
          </div>
        ) : (
          <div className="focus__center">
            <p className="muted">集中するタイマーがありません。</p>
            <button className="btn btn--primary" onClick={() => startPomodoro()}>
              🍅 ポモドーロを開始
            </button>
            {!sideOpen && (
              <button
                className="btn btn--ghost"
                onClick={() => {
                  toggleSide();
                  focusSoon('#focus-side');
                }}
              >
                <Icon name="bookmark" size={16} /> 保存したタイマーから選ぶ
              </button>
            )}
          </div>
        )}

        {showList && (
          <section className="focus__others" aria-label="並列タイマー">
            <h2 className="focus__others-title">
              並列タイマー <span className="count">{timers.length}</span>
              {timers.length > 1 && (
                <span className="muted small">
                  <kbd>←</kbd>
                  <kbd>→</kbd> 切替
                </span>
              )}
            </h2>
            <ul className="orbits">
              {timers.map((x, i) => (
                <OrbitTimer key={x.id} t={x} now={now} index={i} isCenter={x.id === tid} onFocus={() => centerTimer(x.id)} onDismiss={() => dismissOrbit(x.id)} />
              ))}
            </ul>
          </section>
        )}

        {supported && (
          <label className="focus__wake small">
            <input type="checkbox" checked={keepAwake} onChange={(e) => setKeepAwake(e.target.checked)} />
            画面をスリープさせない{keepAwake && (awake ? '(有効)' : '(取得できませんでした)')}
          </label>
        )}
      </div>

      {sideOpen && (
        <aside id="focus-side" className="focus__side glass" aria-label="保存したタイマー" tabIndex={-1}>
          <Presets />
        </aside>
      )}
    </main>
  );
}
