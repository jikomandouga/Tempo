import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Segmented tabs with a pill that slides behind the active tab. Tabs differ in width
 * (some show a key hint), so the pill is measured from the DOM and re-measured on resize.
 * The CSS transition respects reduced motion through the duration tokens.
 */
export function SlidingTabs({ label, activeKey, children }: { label: string; activeKey: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [pill, setPill] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const nav = ref.current;
    if (!nav) return;
    const measure = () => {
      const on = nav.querySelector<HTMLElement>('.tab.is-on');
      setPill(on ? { x: on.offsetLeft, w: on.offsetWidth } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(nav);
    nav.querySelectorAll('.tab').forEach((t) => ro.observe(t));
    return () => ro.disconnect();
  }, [activeKey]);

  return (
    <nav ref={ref} className={`tabs ${pill ? 'has-pill' : ''}`} aria-label={label}>
      {pill && <span className="tabs__pill" style={{ width: pill.w, transform: `translateX(${pill.x}px)` }} aria-hidden="true" />}
      {children}
    </nav>
  );
}
