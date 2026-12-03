import type { Timer } from '../../db/types';
import { Icon } from '../../design/Icon';
import { useUI } from '../../store/ui';
import * as C from './controls';
import { primaryTimer } from './controls';
import { progress } from './engine';
import { Ring } from './Ring';
import { doneWord, stepTone, timeText } from './TimerPanel';

/**
 * Phone-width only (hidden by CSS on wider screens): the running timer as one compact row
 * above the timeline, so it isn't buried below the Inbox. The full panel stays further down.
 */
export function NowCard({ timers, now }: { timers: Timer[]; now: number }) {
  const focusId = useUI((s) => s.focusTimerId);
  const setView = useUI((s) => s.setView);
  const t = primaryTimer(timers, focusId);
  if (!t) return null;
  const others = timers.filter((x) => x.id !== t.id && x.state !== 'done').length;
  return (
    <section className="nowcard card" aria-label="実行中のタイマー(概要)">
      <Ring value={t.type === 'stopwatch' ? 0 : progress(t, now)} tone={stepTone(t)} size={44} stroke={4} />
      <button className="nowcard__main" onClick={() => setView('focus')} aria-label={`${t.label} ${timeText(t, now)}。Focusで開く`}>
        <span className="nowcard__time tnum">{timeText(t, now).replace(/\.\d$/, '')}</span>
        <span className="nowcard__label">
          {t.label}
          {t.state === 'done' && <span className="muted"> ・{doneWord(t)}</span>}
          {others > 0 && <span className="muted"> ・ほか{others}個</span>}
        </span>
      </button>
      {t.state !== 'done' && (
        <button className="btn btn--primary btn--icon" onClick={() => C.togglePause(t)} aria-label={t.state === 'running' ? '一時停止' : '再開'}>
          <Icon name={t.state === 'running' ? 'pause' : 'play'} size={16} />
        </button>
      )}
    </section>
  );
}
