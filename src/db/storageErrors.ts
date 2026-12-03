/**
 * Writes that fail in the background (Dexie promises nobody awaits) would otherwise be lost
 * silently. Surface the ones the user can act on: storage full, or the database closed/blocked.
 */
import { toast } from '../store/toast';

export function storageErrorMessage(err: unknown): string | null {
  const e = err as { name?: string; inner?: { name?: string } } | null;
  const names = [e?.name, e?.inner?.name];
  if (names.includes('QuotaExceededError')) return '保存領域がいっぱいで、変更を保存できませんでした。不要なデータを減らすか、バックアップを保存してください。';
  if (names.some((n) => n === 'DatabaseClosedError' || n === 'OpenFailedError' || n === 'InvalidStateError'))
    return 'データベースに書き込めませんでした。ページを再読み込みしてください(別のタブで更新中の場合はそちらを閉じてください)。';
  return null;
}

export function watchStorageErrors() {
  window.addEventListener('unhandledrejection', (ev) => {
    const message = storageErrorMessage(ev.reason);
    if (message) toast({ message, tone: 'warn', key: 'storage-error', ttl: 30_000 });
  });
}
