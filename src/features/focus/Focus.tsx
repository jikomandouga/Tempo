import { useEffect, useState } from 'react';
import type { Timer } from '../../db/types';
import { Icon } from '../../design/Icon';
import { useUI } from '../../store/ui';
import { Ring } from '../timer/Ring';
import { progress } from '../timer/engine';
import { primaryTimer, startPomodoro } from '../timer/controls';
import { stepTone, timeText, TimerControls } from '../timer/TimerPanel';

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

export function Focus({ timers, now }: { timers: Timer[]; now: number }) {
  const focusId = useUI((s) => s.focusTimerId);
  const setView = useUI((s) => s.setView);
  const [keepAwake, setKeepAwake] = useState(false);
  const awake = useWakeLock(keepAwake);
  const t = primaryTimer(timers, focusId);
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;

  return (
    <main className="focus" aria-label="Focusモード">
      <button className="btn btn--ghost focus__back" onClick={() => setView('today')}>
        <Icon name="chevL" /> Today に戻る <kbd>Esc</kbd>
      </button>
      {t ? (
        <div className="focus__center">
          <Ring value={t.type === 'stopwatch' ? 0 : progress(t, now)} tone={stepTone(t)} size={Math.min(360, window.innerWidth - 48)} stroke={14}>
            <div className="focus__time tnum">{timeText(t, now)}</div>
            <div className="focus__step">{t.steps[t.stepIndex]?.label ?? (t.state === 'done' ? '終了' : '')}</div>
          </Ring>
          <h1 className="focus__label">{t.label}</h1>
          <TimerControls t={t} size="lg" />
        </div>
      ) : (
        <div className="focus__center">
          <p className="muted">集中するタイマーがありません。</p>
          <button className="btn btn--primary" onClick={() => startPomodoro()}>
            🍅 ポモドーロを開始
          </button>
        </div>
      )}
      {supported && (
        <label className="focus__wake small">
          <input type="checkbox" checked={keepAwake} onChange={(e) => setKeepAwake(e.target.checked)} />
          画面をスリープさせない{keepAwake && (awake ? '(有効)' : '(取得できませんでした)')}
        </label>
      )}
    </main>
  );
}
