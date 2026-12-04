import { useEffect, useMemo, useRef, useState } from 'react';
import { createFromParsed } from '../../db/actions';
import { updateSettings, useSettings } from '../../db/settings';
import { parseQuickInput } from '../../lib/nlparse';
import { addDays, dayStart, fmtClock, fmtDay } from '../../lib/time';
import { redoWithToast, undoWithToast } from '../../store/undoToast';
import { proposePlan } from '../schedule/plan';
import { weekStart } from '../schedule/Week';
import { downloadBackup, exportCalendar } from '../data/dataActions';
import { toast } from '../../store/toast';
import { useUI } from '../../store/ui';
import * as C from '../timer/controls';
import { specTitle } from '../timer/engine';
import { usePresets } from '../timer/Presets';
import { ParsedChips } from './ParsedChips';
import { startPlay } from '../pet/play';

interface Command {
  id: string;
  label: string;
  hint?: string;
  keywords?: string;
  run: () => unknown;
}

export function Palette() {
  const open = useUI((s) => s.paletteOpen);
  const setOpen = useUI((s) => s.setPalette);
  if (!open) return null;
  return <PaletteDialog onClose={() => setOpen(false)} />;
}

function PaletteDialog({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('');
  // Track the highlighted command by id, not index: the list can change underneath
  // (saved timers load asynchronously), and the highlight must stay on the same command.
  const [activeId, setActiveId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef<HTMLElement | null>(document.activeElement as HTMLElement | null);
  const ui = useUI();
  const settings = useSettings();
  const presets = usePresets();

  useEffect(() => {
    inputRef.current?.focus();
    const el = restoreFocus.current;
    return () => el?.focus?.();
  }, []);

  const parsed = useMemo(() => (q.trim() ? parseQuickInput(q) : null), [q]);

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [];
    if (parsed) {
      if (parsed.startMin != null) {
        list.push({
          id: 'add-block',
          label: `予定を追加: ${parsed.title || '予定'}`,
          hint: 'Enter',
          run: async () => {
            const r = await createFromParsed(parsed, ui.day);
            if (r?.kind === 'block') {
              ui.setDay(r.block.start);
              ui.selectBlock(r.block.id);
              toast({ message: `${fmtDay(r.block.start)} ${fmtClock(r.block.start)} に追加しました`, tone: 'success' });
            }
          },
        });
      }
      if (!parsed.title && parsed.durationMin) {
        list.push({ id: 'start-n', label: `${parsed.durationMin}分タイマーを開始`, run: () => C.startCountdown('', parsed.durationMin!) });
      }
      if (parsed.title && parsed.startMin == null) {
        list.push({
          id: 'add-task',
          label: `タスクを追加: ${parsed.title}`,
          run: async () => {
            await createFromParsed(parsed, ui.day);
            toast({ message: `Inboxに「${parsed.title}」を追加しました`, tone: 'success' });
          },
        });
        list.push({
          id: 'start-task-timer',
          label: `「${parsed.title}」のタイマーを${parsed.durationMin ?? 25}分で開始`,
          run: () => C.startCountdown(parsed.title, parsed.durationMin ?? 25),
        });
      }
    }
    const saved: Command[] = presets.map((p) => ({
      id: `preset-${p.id}`,
      label: p.items.length > 1 ? `セット「${p.name}」の${p.items.length}個を同時に開始` : `保存したタイマー「${p.name}」を開始`,
      keywords: `preset 保存 セット ${p.items.map(specTitle).join(' ')}`,
      run: () => C.startPreset(p),
    }));
    // Saved timers go after the built-in commands: they load asynchronously, and prepending
    // them would change what Enter runs right after opening the palette.
    const statics: Command[] = [
      { id: 'pomo', label: 'ポモドーロを開始', keywords: 'pomodoro タイマー 集中', run: () => C.startPomodoro() },
      { id: 'sw', label: 'ストップウォッチを開始', keywords: 'stopwatch 計測', run: () => C.startStopwatch() },
      ...[5, 15, 25, 50].map((m) => ({ id: `cd${m}`, label: `${m}分タイマーを開始`, keywords: 'countdown タイマー', run: () => C.startCountdown('', m) })),
      ...(settings.pet.enabled
        ? [
            { id: 'play', label: '🎮 ゲームを始める(今日の残り時間を計る)', keywords: 'game ゲーム 遊ぶ play', run: () => startPlay() },
            {
              id: 'play-log',
              label: 'ゲーム時間を記録…',
              keywords: 'game ゲーム 記録 あとから 手入力',
              run: () => {
                ui.setPetOpen(true);
                requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('pet-record-min')?.focus()));
              },
            },
            { id: 'pet', label: 'ペットを見る', keywords: 'pet ペット 育成 xp ごほうび 成長', run: () => ui.setPetOpen(true) },
          ]
        : []),
      { id: 'today', label: 'Today を表示', keywords: 'today 今日 タイムライン', run: () => (ui.setView('today'), ui.setDay(Date.now())) },
      { id: 'week', label: 'Week を表示', hint: 'W', keywords: 'week 週 カレンダー', run: () => ui.setView('week') },
      { id: 'focus', label: 'Focus モードへ', hint: 'F', keywords: 'focus 集中', run: () => ui.setView('focus') },
      {
        id: 'plan-day',
        label: 'おまかせ配置(表示中の日)',
        keywords: 'auto schedule plan 自動 配置 再配置 計画',
        run: () => (ui.view !== 'today' && ui.view !== 'week' && ui.setView('today'), proposePlan(dayStart(ui.day), addDays(ui.day, 1))),
      },
      {
        id: 'plan-week',
        label: 'おまかせ配置(今週の残り)',
        keywords: 'auto schedule plan week 自動 配置 週',
        run: () => (ui.setView('week'), proposePlan(Math.max(weekStart(ui.day), dayStart(Date.now())), addDays(weekStart(ui.day), 7))),
      },
      { id: 'shutdown', label: '1日の終わりに(振り返り)', keywords: 'shutdown review 振り返り 終わり', run: () => (ui.setView('today'), ui.setDay(Date.now()), ui.setShutdown(true)) },
      { id: 'insights', label: 'Insights を表示', hint: 'I', keywords: 'insights 分析 集計 統計 見積もり', run: () => ui.setView('insights') },
      { id: 'ics-export', label: 'カレンダー(.ics)に書き出す', keywords: 'export ics calendar 書き出し エクスポート google', run: () => exportCalendar() },
      { id: 'ics-import', label: 'カレンダー(.ics)を読み込む…', keywords: 'import ics calendar 読み込み インポート google', run: () => ui.setSettings(true) },
      { id: 'backup', label: 'バックアップ(.json)を保存', keywords: 'backup export json バックアップ 保存', run: () => downloadBackup() },
      { id: 'undo', label: '元に戻す', hint: 'Ctrl Z', keywords: 'undo', run: () => undoWithToast() },
      { id: 'redo', label: 'やり直す', hint: 'Ctrl Shift Z', keywords: 'redo', run: () => redoWithToast() },
      { id: 'inbox', label: ui.inboxOpen ? 'Inbox を閉じる' : 'Inbox を開く', keywords: 'inbox タスク', run: () => ui.toggleInbox() },
      {
        id: 'newtask',
        label: 'タスクを追加…',
        hint: 'N',
        keywords: 'task new',
        run: () => {
          // Same as the N key: the Inbox (with the quick-add field) lives in Today/Week.
          if (ui.view !== 'today' && ui.view !== 'week') ui.setView('today');
          if (!ui.inboxOpen) ui.toggleInbox();
          setTimeout(() => document.getElementById('quickadd')?.focus(), 0);
        },
      },
      {
        id: 'theme',
        label: `テーマ: ${settings.theme === 'system' ? 'システム' : settings.theme === 'light' ? 'ライト' : 'ダーク'} → 切替`,
        keywords: 'theme dark light ダーク ライト',
        run: () => updateSettings({ theme: settings.theme === 'system' ? 'light' : settings.theme === 'light' ? 'dark' : 'system' }),
      },
      {
        id: 'density',
        label: `表示密度: ${settings.density === 'normal' ? '標準' : 'コンパクト'} → 切替`,
        keywords: 'density compact 密度',
        run: () => updateSettings({ density: settings.density === 'normal' ? 'compact' : 'normal' }),
      },
      { id: 'settings', label: '設定を開く', keywords: 'settings 設定', run: () => ui.setSettings(true) },
      ...saved,
    ];
    const needle = q.trim().toLowerCase();
    const matched = needle ? statics.filter((c) => (c.label + ' ' + (c.keywords ?? '')).toLowerCase().includes(needle)) : statics;
    // Quick-input details (time, length, date, tag, importance, 固定) mean the user is creating
    // something; otherwise matching commands come first.
    const creating =
      !!parsed &&
      (parsed.startMin != null || parsed.durationMin != null || parsed.date != null || parsed.dayOffset != null || parsed.tags.length > 0 || parsed.importance != null || !!parsed.hard);
    return creating ? [...list, ...matched] : [...matched, ...list];
  }, [parsed, q, ui, settings, presets]);

  useEffect(() => setActiveId(null), [q]);
  const found = commands.findIndex((c) => c.id === activeId);
  const idx = found === -1 ? 0 : found;
  // aria-activedescendant keeps focus in the input, so keep the active option in view.
  const activeCmd = commands[idx]?.id;
  useEffect(() => {
    if (activeCmd) document.getElementById(`cmd-${activeCmd}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeCmd]);
  const move = (d: number) => {
    const next = commands[Math.min(commands.length - 1, Math.max(0, idx + d))];
    if (next) setActiveId(next.id);
  };

  const run = async (c?: Command) => {
    if (!c) return;
    onClose();
    await c.run();
  };

  return (
    <div className="overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette glass" role="dialog" aria-modal="true" aria-label="コマンドパレット">
        <input
          ref={inputRef}
          className="palette__input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="コマンド、または「会議 15時 30分」「資料作成 45分」「5分」…"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={commands[idx] ? `cmd-${commands[idx].id}` : undefined}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              move(1);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              move(-1);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              void run(commands[idx]);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            } else if (e.key === 'Tab') {
              e.preventDefault();
            }
          }}
        />
        {parsed && <ParsedChips p={parsed} />}
        <ul id="palette-list" className="palette__list" role="listbox">
          {commands.length === 0 && <li className="muted small palette__empty">該当するコマンドはありません</li>}
          {commands.map((c, i) => (
            <li
              key={c.id}
              id={`cmd-${c.id}`}
              role="option"
              aria-selected={i === idx}
              className={`palette__item ${i === idx ? 'is-active' : ''}`}
              onPointerMove={() => c.id !== activeId && setActiveId(c.id)}
              onClick={() => void run(c)}
            >
              <span>{c.label}</span>
              {c.hint && <kbd>{c.hint}</kbd>}
            </li>
          ))}
        </ul>
        <footer className="palette__foot muted small">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> 選択
          </span>
          <span>
            <kbd>Enter</kbd> 実行
          </span>
          <span>
            <kbd>Esc</kbd> 閉じる
          </span>
        </footer>
      </div>
    </div>
  );
}
