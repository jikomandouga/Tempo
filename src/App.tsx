import { useEffect, useMemo, useRef } from 'react';
import { useSettings } from './db/settings';
import { setVolume, unlockAudioOnGesture } from './adapters/audio';
import { Icon } from './design/Icon';
import { SlidingTabs } from './design/SlidingTabs';
import { NowCard } from './features/timer/NowCard';
import { Toasts } from './design/Toasts';
import { Focus } from './features/focus/Focus';
import { Inbox } from './features/inbox/Inbox';
import { Palette } from './features/palette/Palette';
import { DaySummary } from './features/schedule/DaySummary';
import { Timeline } from './features/schedule/Timeline';
import { SettingsDialog } from './features/settings/SettingsDialog';
import { usePlan } from './features/schedule/plan';
import { PlanPanel } from './features/schedule/PlanPanel';
import { Shutdown } from './features/schedule/Shutdown';
import { Week } from './features/schedule/Week';
import { useHistory } from './db/history';
import { Insights } from './features/insights/InsightsView';
import { maybeRemindBackup } from './features/data/dataActions';
import { redoWithToast, undoWithToast } from './store/undoToast';
import { extendTimer, primaryTimer, togglePause } from './features/timer/controls';
import { progress, remainingMs } from './features/timer/engine';
import { useReminders } from './features/notify/useReminders';
import { useFaviconProgress } from './features/notify/useFavicon';
import { useIdleCheck } from './features/notify/useIdle';
import { useNow, useTimerRuntime, useTimers } from './features/timer/runtime';
import { timeText, TimerPanel } from './features/timer/TimerPanel';
import { useUI } from './store/ui';
import { dayStart } from './lib/time';
import { PetCard } from './features/pet/PetCard';
import { PetDialog } from './features/pet/PetDialog';

const isTyping = (el: Element | null) =>
  !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el as HTMLElement).isContentEditable);

function useGlobalShortcuts(primaryId?: string) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ui = useUI.getState();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ui.setPalette(!ui.paletteOpen);
        return;
      }
      // Global undo/redo — text fields keep their own native undo; dialogs block it.
      if (mod && !e.altKey && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
        if (e.isComposing || isTyping(document.activeElement) || ui.paletteOpen || ui.settingsOpen || ui.shutdownOpen || ui.petOpen) return;
        e.preventDefault();
        if (e.key.toLowerCase() === 'y' || e.shiftKey) void redoWithToast();
        else void undoWithToast();
        return;
      }
      if (e.isComposing || mod || e.altKey) return;
      if (ui.paletteOpen || ui.settingsOpen || ui.shutdownOpen || ui.petOpen || isTyping(document.activeElement)) return;
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        if (ui.view !== 'today' && ui.view !== 'week') ui.setView('today');
        if (!ui.inboxOpen) ui.toggleInbox();
        setTimeout(() => document.getElementById('quickadd')?.focus(), 0);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        ui.setView(ui.view === 'focus' ? 'today' : 'focus');
      } else if (e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        ui.setView(ui.view === 'week' ? 'today' : 'week');
      } else if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        ui.setView(ui.view === 'insights' ? 'today' : 'insights');
      } else if (e.key === 'Escape' && usePlan.getState().result) {
        usePlan.getState().close();
      } else if (e.key === 'Escape' && ui.view === 'focus') {
        ui.setView('today');
      } else if ((e.key === '+' || e.key === ';') && primaryId) {
        e.preventDefault();
        void extendTimer(primaryId, 5);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [primaryId]);
}

function useAppearance() {
  const s = useSettings();
  useEffect(() => {
    const root = document.documentElement;
    if (s.theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', s.theme);
    root.setAttribute('data-density', s.density);
    if (s.reducedMotion === 'system') root.removeAttribute('data-motion');
    else root.setAttribute('data-motion', s.reducedMotion === 'on' ? 'reduce' : 'full');
    setVolume(s.volume);
  }, [s.theme, s.density, s.reducedMotion, s.volume]);
}

export default function App() {
  const timers = useTimers();
  useTimerRuntime(timers);
  useAppearance();

  const { view, setView, inboxOpen, toggleInbox, setPalette, setSettings, focusTimerId } = useUI();
  const undoTop = useHistory((s) => s.undo.at(-1)?.label);
  const redoTop = useHistory((s) => s.redo.at(-1)?.label);
  const list = useMemo(() => timers ?? [], [timers]);
  const anyRunning = list.some((t) => t.state === 'running');
  const now = useNow(anyRunning);
  const primary = primaryTimer(list, focusTimerId);
  useGlobalShortcuts(primary?.id);
  useReminders();
  useFaviconProgress(primary, now);
  useIdleCheck();

  // Midnight rollover: if the app stays open overnight and the user was looking at "today",
  // follow the calendar to the new today (a deliberately chosen other day is left alone).
  const today = dayStart(now);
  const prevToday = useRef(today);
  useEffect(() => {
    if (today === prevToday.current) return;
    if (useUI.getState().day === prevToday.current) useUI.getState().setDay(today);
    prevToday.current = today;
  }, [today]);

  useEffect(() => unlockAudioOnGesture(), []);
  useEffect(() => {
    // Not at the very first paint: a calm reminder a little after start.
    const id = setTimeout(() => void maybeRemindBackup(), 4000);
    return () => clearTimeout(id);
  }, []);
  useEffect(() => {
    void navigator.storage?.persist?.().catch(() => undefined);
  }, []);

  // Space toggles the timer in Focus view.
  useEffect(() => {
    if (view !== 'focus' || !primary) return;
    const h = (e: KeyboardEvent) => {
      const el = document.activeElement;
      const ui = useUI.getState();
      if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      // Dialogs and the palette own the keyboard; Space on a control activates that control.
      if (ui.paletteOpen || ui.settingsOpen || ui.shutdownOpen || ui.petOpen) return;
      if (isTyping(el) || el instanceof HTMLButtonElement || el?.tagName === 'A' || el?.tagName === 'SUMMARY' || el?.tagName === 'SELECT') return;
      e.preventDefault();
      void togglePause(primary);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [view, primary]);

  // Peripheral status: remaining time in the tab title.
  // If the chosen timer has finished, the title follows a still-running one.
  const titled = primary && primary.state !== 'done' ? primary : list.find((t) => t.state === 'running');
  const title = titled ? `${titled.state === 'paused' ? '⏸' : '▶'} ${timeText(titled, now).replace(/\.\d$/, '')} ${titled.label} — Tempo` : 'Tempo';
  useEffect(() => {
    document.title = title;
  }, [title]);

  // Screen-reader announcement once per minute (not every second).
  const srText = primary && primary.state === 'running' && primary.type !== 'stopwatch' ? `${primary.label} 残り${Math.ceil(remainingMs(primary, now) / 60_000)}分` : '';

  return (
    <div className={`app view-${view}`}>
      {primary && primary.state !== 'done' && primary.type !== 'stopwatch' && view !== 'focus' && (
        <div className={`edgebar ${primary.state === 'paused' ? 'is-paused' : ''}`} aria-hidden="true">
          <span style={{ transform: `scaleX(${1 - progress(primary, now)})` }} />
        </div>
      )}
      <header className="topbar">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={24} height={24} />
          <span>Tempo</span>
        </div>
        <SlidingTabs label="画面" activeKey={view}>
          <button className={`tab ${view === 'today' ? 'is-on' : ''}`} aria-current={view === 'today' ? 'page' : undefined} onClick={() => setView('today')}>
            Today
          </button>
          <button className={`tab ${view === 'week' ? 'is-on' : ''}`} aria-current={view === 'week' ? 'page' : undefined} onClick={() => setView('week')}>
            Week <kbd>W</kbd>
          </button>
          <button className={`tab ${view === 'focus' ? 'is-on' : ''}`} aria-current={view === 'focus' ? 'page' : undefined} onClick={() => setView('focus')}>
            Focus <kbd>F</kbd>
          </button>
          <button className={`tab tab--minor ${view === 'insights' ? 'is-on' : ''}`} aria-current={view === 'insights' ? 'page' : undefined} onClick={() => setView('insights')} title="Insights (I)" aria-label="Insights">
            <Icon name="chart" size={16} /> <span className="tab__text">Insights</span>
          </button>
        </SlidingTabs>
        <button className="search" onClick={() => setPalette(true)} aria-label="コマンドパレットを開く (Ctrl+K)">
          <Icon name="search" size={16} />
          <span>検索・コマンド・クイック追加</span>
          <kbd>Ctrl K</kbd>
        </button>
        <div className="topbar__right">
          <button className="btn btn--ghost btn--icon topbar__search" onClick={() => setPalette(true)} aria-label="検索・コマンド (Ctrl+K)">
            <Icon name="search" />
          </button>
          <button className="btn btn--ghost btn--icon" onClick={() => void undoWithToast()} disabled={!undoTop} aria-label={undoTop ? `元に戻す: ${undoTop} (Ctrl+Z)` : '元に戻す (Ctrl+Z)'} title={undoTop ? `元に戻す: ${undoTop} (Ctrl+Z)` : '元に戻す (Ctrl+Z)'}>
            <Icon name="undo" />
          </button>
          <button className="btn btn--ghost btn--icon" onClick={() => void redoWithToast()} disabled={!redoTop} aria-label={redoTop ? `やり直す: ${redoTop} (Ctrl+Shift+Z)` : 'やり直す (Ctrl+Shift+Z)'} title={redoTop ? `やり直す: ${redoTop} (Ctrl+Shift+Z)` : 'やり直す (Ctrl+Shift+Z)'}>
            <Icon name="redo" />
          </button>
          {(view === 'today' || view === 'week') && (
            <button className={`btn btn--ghost btn--icon ${inboxOpen ? 'is-on' : ''}`} onClick={toggleInbox} aria-pressed={inboxOpen} aria-label="Inboxの表示切替">
              <Icon name="inbox" />
            </button>
          )}
          <button className="btn btn--ghost btn--icon" onClick={() => setSettings(true)} aria-label="設定">
            <Icon name="gear" />
          </button>
        </div>
      </header>

      {view === 'focus' ? (
        <Focus timers={list} now={now} />
      ) : view === 'insights' ? (
        <Insights now={now} />
      ) : view === 'week' ? (
        <main className={`bento bento--week ${inboxOpen ? '' : 'bento--noinbox'}`}>
          {inboxOpen && <Inbox />}
          <Week now={now} timers={list} />
        </main>
      ) : (
        <main className={`bento ${inboxOpen ? '' : 'bento--noinbox'}`}>
          <NowCard timers={list} now={now} />
          {inboxOpen && <Inbox />}
          <Timeline now={now} timers={list} />
          <div className="side">
            <TimerPanel timers={list} now={now} />
            <PetCard />
            <DaySummary now={now} />
          </div>
        </main>
      )}

      {/* Phone width: the screens move to a bottom tab bar (hidden by CSS on wider screens). */}
      <nav className="tabbar" aria-label="画面">
        {(
          [
            ['today', 'Today', 'timer'],
            ['week', 'Week', 'calendar'],
            ['focus', 'Focus', 'focus'],
            ['insights', 'Insights', 'chart'],
          ] as const
        ).map(([v, label, icon]) => (
          <button key={v} className={`tabbar__btn ${view === v ? 'is-on' : ''}`} aria-current={view === v ? 'page' : undefined} onClick={() => setView(v)}>
            <Icon name={icon} size={20} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <div className="sr-only" aria-live="polite">
        {srText}
      </div>
      {(view === 'today' || view === 'week') && <PlanPanel />}
      <Palette />
      <SettingsDialog />
      <Shutdown />
      <PetDialog />
      <Toasts />
    </div>
  );
}
