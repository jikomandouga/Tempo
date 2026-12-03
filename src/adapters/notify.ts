/** Notification adapter (OS notifications via the Notification API / service worker). */
export type NotifyPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export function notifyPermission(): NotifyPermission {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

export async function requestNotifyPermission(): Promise<NotifyPermission> {
  if (typeof Notification === 'undefined') return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function notify(title: string, body: string, tag?: string): Promise<void> {
  if (notifyPermission() !== 'granted') return;
  const opts: NotificationOptions = { body, tag, icon: '/icon-192.png' };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.showNotification(title, opts);
      return;
    }
  } catch {
    /* fall back to page notification */
  }
  try {
    new Notification(title, opts);
  } catch {
    /* some platforms only allow SW notifications */
  }
}
