/**
 * Open/close a native <dialog> from state, and give keyboard focus back to whatever opened it
 * (not every browser restores it; a programmatic close or Esc would otherwise leave it on <body>).
 */
import { type RefObject, useEffect, useRef } from 'react';

export function useModalDialog(ref: RefObject<HTMLDialogElement | null>, open: boolean) {
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    // Esc, the close button and state changes all end in the dialog's own close event.
    const onClose = () => {
      const el = opener.current;
      opener.current = null;
      // After React has applied the closing render (the opener may have moved or gone).
      requestAnimationFrame(() => {
        if (el?.isConnected && !d.open && (document.activeElement === document.body || !document.activeElement)) el.focus();
      });
    };
    d.addEventListener('close', onClose);
    return () => d.removeEventListener('close', onClose);
  }, [ref]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [ref, open]);
}
