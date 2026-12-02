import { create } from 'zustand';

export interface Toast {
  id: number;
  message: string;
  tone?: 'info' | 'success' | 'warn';
  action?: { label: string; run: () => void };
  ttl?: number;
  /** A new toast with the same key replaces the old one (no stacking of stale offers). */
  key?: string;
}

interface ToastState {
  toasts: Toast[];
  push: (t: Omit<Toast, 'id'>) => void;
  dismiss: (id: number) => void;
}

let seq = 0;

export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  push: (t) => {
    const id = ++seq;
    set((s) => ({ toasts: [...s.toasts.filter((x) => !t.key || x.key !== t.key).slice(-3), { ...t, id }] }));
    const ttl = t.ttl ?? (t.action ? 10_000 : 5000);
    if (ttl > 0) setTimeout(() => get().dismiss(id), ttl);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })),
}));

export const toast = (t: Omit<Toast, 'id'>) => useToasts.getState().push(t);
