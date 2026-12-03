/** UI-side data actions: calendar export/import and JSON backup/restore. */
import { buildICS, importEvents } from '../../db/calendar';
import { buildBackup, markBackedUp, restoreBackup, summarize, validateBackup } from '../../db/backup';
import { db } from '../../db/db';
import { getSettings } from '../../db/settings';
import { download, parseICS } from '../../lib/ics';
import { toast } from '../../store/toast';
import { undoToast } from '../../store/undoToast';
import { usePlan } from '../schedule/plan';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
};

export async function exportCalendar() {
  const { text, count } = await buildICS();
  if (!count) {
    toast({ message: '書き出す予定がありません' });
    return '書き出す予定がありません';
  }
  download(`tempo-${today()}.ics`, text, 'text/calendar;charset=utf-8');
  const message = `${count}件の予定をカレンダー形式(.ics)で書き出しました`;
  toast({ message, tone: 'success' });
  return message;
}

const MAX_BYTES = 20 * 1024 * 1024;

/**
 * Returns an error message for the caller to show inline (the settings dialog is modal,
 * so a toast behind it would be unreachable). On success the undo toast is shown and the
 * caller closes the dialog so that toast can be used.
 */
export async function importCalendarFile(file: File): Promise<{ error: string } | { ok: true }> {
  if (file.size > MAX_BYTES) return { error: 'ファイルが大きすぎます(20MBまで)' };
  const text = await file.text();
  if (!/BEGIN:VCALENDAR/i.test(text)) return { error: 'カレンダー(.ics)のファイルではありません' };
  const parsed = parseICS(text);
  const { report, entry } = await importEvents(parsed);
  const notes: string[] = [];
  if (report.old) notes.push(`30日より前の${report.old}件`);
  if (parsed.skipped.allDay) notes.push(`終日の${parsed.skipped.allDay}件`);
  if (parsed.skipped.unsupported.length) notes.push(`対応していない繰り返しの${parsed.skipped.unsupported.length}件(最初の1回のみ)`);
  const msg = `カレンダーを読み込みました:追加 ${report.added}件・更新 ${report.updated}件` + (report.removed ? `・キャンセルで削除 ${report.removed}件` : '') + (notes.length ? `(読み込まなかったもの:${notes.join('、')})` : '');
  undoToast(msg, entry, 'success');
  return { ok: true };
}

export async function downloadBackup() {
  const b = await buildBackup();
  download(`tempo-backup-${today()}.json`, JSON.stringify(b), 'application/json');
  await markBackedUp(b.exportedAt);
  const s = summarize(b);
  const message = `バックアップを保存しました(タスク${s.tasks}・予定${s.blocks}・記録${s.sessions})`;
  toast({ message, tone: 'success' });
  return message;
}

/** Restore replaces everything: the caller confirms first (see `readBackupFile`). */
export async function readBackupFile(file: File) {
  if (file.size > MAX_BYTES) return { error: 'ファイルが大きすぎます(20MBまで)' } as const;
  let json: unknown;
  try {
    json = JSON.parse(await file.text());
  } catch {
    return { error: 'JSONとして読めないファイルです' } as const;
  }
  const v = validateBackup(json);
  return typeof v === 'string' ? ({ error: v } as const) : ({ backup: v, summary: summarize(v) } as const);
}

export async function applyRestore(b: Awaited<ReturnType<typeof buildBackup>>) {
  await restoreBackup(b);
  usePlan.getState().close();
  toast({ message: 'バックアップから復元しました', tone: 'success' });
}

const REMIND_DAYS = 7;
let reminded = false;

/**
 * Calm reminder (once per session): browser storage can be cleared, so suggest a backup
 * when there is real data and none was saved in the last week.
 */
export async function maybeRemindBackup(now = Date.now()) {
  if (reminded) return;
  reminded = true;
  const s = await getSettings();
  const [tasks, blocks, sessions] = await Promise.all([db.tasks.count(), db.blocks.count(), db.sessions.count()]);
  if (tasks + blocks + sessions < 20) return;
  if (s.lastBackupAt && now - s.lastBackupAt < REMIND_DAYS * 86_400_000) return;
  toast({
    message: s.lastBackupAt ? `最後のバックアップから${Math.floor((now - s.lastBackupAt) / 86_400_000)}日たちました。データはこのブラウザの中だけにあります。` : 'データはこのブラウザの中だけにあります。ときどきバックアップを保存しておくと安心です。',
    action: { label: 'バックアップを保存', run: () => void downloadBackup() },
    ttl: 20_000,
  });
}
