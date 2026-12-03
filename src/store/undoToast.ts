import { type Entry, redo, revert, undo } from '../db/history';
import { toast } from './toast';

/** A toast whose "元に戻す" reverts exactly this step (if nothing changed it since). */
export function undoToast(message: string, entry: Entry | null, tone?: 'info' | 'success' | 'warn') {
  toast({
    message,
    tone,
    key: 'undo',
    action: entry
      ? {
          label: '元に戻す',
          run: async () => {
            if (!(await revert(entry))) toast({ message: 'その後に変更されたため、この操作は元に戻せません', tone: 'warn' });
          },
        }
      : undefined,
  });
}

export async function undoWithToast() {
  const r = await undo();
  if (r.ok) toast({ message: `元に戻しました: ${r.label}`, action: { label: 'やり直す', run: () => void redoWithToast() }, ttl: 5000 });
  else if (r.reason === 'conflict') toast({ message: `「${r.label}」はその後に変更されたため戻せませんでした`, tone: 'warn' });
  else toast({ message: '元に戻せる操作はありません' });
}

export async function redoWithToast() {
  const r = await redo();
  if (r.ok) toast({ message: `やり直しました: ${r.label}`, ttl: 4000 });
  else if (r.reason === 'conflict') toast({ message: `「${r.label}」はその後に変更されたためやり直せませんでした`, tone: 'warn' });
  else toast({ message: 'やり直せる操作はありません' });
}
