/**
 * Idle detection (DESIGN.md 3.1). Only time spent with Tempo visible and untouched counts as
 * idle: when the tab is hidden the user may be working elsewhere, so tracking restarts.
 * When input resumes after `idleMin` minutes, and that span touched a running timer or a
 * recorded session, the user is asked whether to exclude it from the record.
 */
import { useEffect } from 'react';
import { excludeIdle, idleImpactMs, revertIdle } from '../../db/idle';
import { getSettings } from '../../db/settings';
import { fmtMinutes, MIN } from '../../lib/time';
import { toast } from '../../store/toast';

const EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;

export function useIdleCheck(anyRunning: boolean) {
  useEffect(() => {
    let last = Date.now();
    let asking = false;

    const onInput = async () => {
      const now = Date.now();
      const since = last;
      last = now;
      if (asking || document.visibilityState !== 'visible') return;
      const { idleMin } = await getSettings();
      if (!idleMin || now - since < idleMin * MIN) return;
      asking = true;
      try {
        const span: [number, number] = [since, now];
        const impact = await idleImpactMs(span);
        if (impact < MIN) return;
        toast({
          message: `${fmtMinutes((now - since) / MIN)}操作がありませんでした。そのうちタイマーで計っていた${fmtMinutes(impact / MIN)}を記録から除外しますか?`,
          key: 'idle',
          ttl: 60_000,
          action: {
            label: '除外する',
            run: async () => {
              const applied = await excludeIdle(span);
              toast({
                message: '記録から除外しました',
                tone: 'success',
                key: 'idle',
                action: { label: '元に戻す', run: () => void revertIdle(applied) },
              });
            },
          },
        });
      } finally {
        asking = false;
      }
    };
    // Coming back to the tab starts a fresh observation (we can't know what happened meanwhile).
    const onVis = () => {
      if (document.visibilityState === 'visible') last = Date.now();
    };
    const throttled = (() => {
      let t = 0;
      return () => {
        const now = Date.now();
        if (now - t < 1000) return;
        t = now;
        void onInput();
      };
    })();
    EVENTS.forEach((e) => window.addEventListener(e, throttled, { passive: true }));
    document.addEventListener('visibilitychange', onVis);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, throttled));
      document.removeEventListener('visibilitychange', onVis);
    };
    // Re-arm when timers start/stop so a fresh run doesn't inherit an old quiet period.
  }, [anyRunning]);
}
