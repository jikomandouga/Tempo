import { create } from 'zustand';
import { dayStart } from '../lib/time';

export type View = 'today' | 'focus';

interface UIState {
  view: View;
  day: number;
  inboxOpen: boolean;
  paletteOpen: boolean;
  settingsOpen: boolean;
  selectedBlockId?: string;
  editingBlockId?: string;
  focusTimerId?: string;
  setView: (v: View) => void;
  setDay: (d: number) => void;
  toggleInbox: () => void;
  setPalette: (open: boolean) => void;
  setSettings: (open: boolean) => void;
  selectBlock: (id?: string) => void;
  editBlock: (id?: string) => void;
  setFocusTimer: (id?: string) => void;
}

const readInbox = () => {
  try {
    return localStorage.getItem('tempo.inboxOpen') !== '0';
  } catch {
    return true;
  }
};

export const useUI = create<UIState>((set) => ({
  view: 'today',
  day: dayStart(Date.now()),
  inboxOpen: readInbox(),
  paletteOpen: false,
  settingsOpen: false,
  setView: (view) => set({ view }),
  setDay: (d) => set({ day: dayStart(d), selectedBlockId: undefined, editingBlockId: undefined }),
  toggleInbox: () =>
    set((s) => {
      try {
        localStorage.setItem('tempo.inboxOpen', s.inboxOpen ? '0' : '1');
      } catch {
        /* per-viewer convenience only */
      }
      return { inboxOpen: !s.inboxOpen };
    }),
  setPalette: (paletteOpen) => set({ paletteOpen }),
  setSettings: (settingsOpen) => set({ settingsOpen }),
  selectBlock: (selectedBlockId) => set({ selectedBlockId }),
  // Starting an edit selects the block; ending one (undefined) leaves the selection alone,
  // so a blur caused by clicking another block doesn't override that new selection.
  editBlock: (editingBlockId) => set(editingBlockId ? { editingBlockId, selectedBlockId: editingBlockId } : { editingBlockId: undefined }),
  setFocusTimer: (focusTimerId) => set({ focusTimerId }),
}));
