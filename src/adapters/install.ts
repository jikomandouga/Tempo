/**
 * PWA install (DESIGN.md 5.3: alarms only ring while Tempo is open, so installing it as an app
 * is the recommended way to use it). Chromium fires `beforeinstallprompt`; we keep the event so a
 * button can show the browser's install dialog later. Other browsers get the manual hint.
 */
import { useSyncExternalStore } from 'react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const isStandalone = () =>
  typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);

/** Call once at startup, before React renders, so an early event is not missed. */
export function initInstall(onAvailable?: () => void) {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we show our own button instead of the mini-infobar
    deferred = e as InstallPromptEvent;
    emit();
    onAvailable?.();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    emit();
  });
}

export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null; // an event can be used only once
  emit();
  await e.prompt();
  return (await e.userChoice).outcome === 'accepted';
}

export function useCanInstall(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => deferred != null,
    () => false,
  );
}
