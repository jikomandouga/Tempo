import type { Parsed } from '../../lib/nlparse';
import { fmtMinutes } from '../../lib/time';

const hm = (m: number) => `${m >= 1440 ? '翌' : ''}${Math.floor((m % 1440) / 60)}:${String(m % 60).padStart(2, '0')}`;

/** Live preview of how the quick input was understood (recognition over recall). */
export function ParsedChips({ p }: { p: Parsed }) {
  const chips: { k: string; v: string; tone?: string }[] = [];
  chips.push(
    p.startMin != null
      ? { k: '種類', v: '予定', tone: 'accent' }
      : p.title
        ? { k: '種類', v: 'タスク' }
        : { k: '種類', v: p.durationMin ? 'タイマー' : '—' },
  );
  if (p.title) chips.push({ k: 'タイトル', v: p.title });
  // Without a time, the date becomes a task's deadline.
  const dateK = p.startMin == null && p.title ? '締切' : '日付';
  if (p.date) chips.push({ k: dateK, v: `${p.date.year ? `${p.date.year}/` : ''}${p.date.month}/${p.date.day}` });
  else if (p.dayOffset != null) chips.push({ k: dateK, v: ['今日', '明日', '明後日'][p.dayOffset] ?? `+${p.dayOffset}日` });
  if (p.startMin != null) chips.push({ k: '時刻', v: p.endMin != null ? `${hm(p.startMin)}〜${hm(p.endMin)}` : hm(p.startMin) });
  if (p.durationMin != null) chips.push({ k: '長さ', v: fmtMinutes(p.durationMin) });
  for (const t of p.tags) chips.push({ k: 'タグ', v: `#${t}` });
  if (p.hard) chips.push({ k: '', v: '🔒 固定', tone: 'hard' });
  if (p.importance) chips.push({ k: '重要度', v: ['', '低', '中', '高'][p.importance] });
  return (
    <div className="parsed" aria-live="polite">
      {chips.map((c, i) => (
        <span key={i} className={`pchip ${c.tone ? `pchip--${c.tone}` : ''}`}>
          {c.k && <span className="pchip__k">{c.k}</span>}
          {c.v}
        </span>
      ))}
    </div>
  );
}
