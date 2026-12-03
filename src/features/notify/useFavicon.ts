/**
 * Peripheral cue (DESIGN.md 3.5): the tab's favicon becomes a progress ring for the
 * timer in focus, so remaining time is visible from the tab strip. Redrawn only when the
 * ring would visibly change (1/48 steps) or the state changes; the app icon comes back
 * when nothing runs.
 */
import { useEffect, useRef } from 'react';
import type { Timer } from '../../db/types';
import { currentStep, progress } from '../timer/engine';

const STEPS = 48;

function restore(link: HTMLLinkElement, href: string) {
  link.type = 'image/svg+xml';
  link.href = href;
}

function iconLink(): HTMLLinkElement | null {
  return document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
}

function draw(frac: number, state: Timer['state'], isBreak: boolean): string {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) return '';
  const mid = size / 2;
  const r = 25;
  g.lineWidth = 10;
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(128,128,140,0.35)';
  g.beginPath();
  g.arc(mid, mid, r, 0, Math.PI * 2);
  g.stroke();
  // Remaining part of the ring, like the in-app ring.
  const remaining = 1 - frac;
  if (remaining > 0.001) {
    const grad = g.createLinearGradient(0, 0, size, size);
    if (isBreak) {
      grad.addColorStop(0, '#14b8a6');
      grad.addColorStop(1, '#0f8a7a');
    } else {
      grad.addColorStop(0, '#5b54f0');
      grad.addColorStop(1, '#8b5cf6');
    }
    g.strokeStyle = state === 'paused' ? '#9ca3af' : grad;
    g.beginPath();
    g.arc(mid, mid, r, -Math.PI / 2, -Math.PI / 2 + remaining * Math.PI * 2);
    g.stroke();
  }
  if (state === 'paused') {
    g.fillStyle = '#6b7280';
    g.fillRect(mid - 8, mid - 9, 6, 18);
    g.fillRect(mid + 2, mid - 9, 6, 18);
  }
  return c.toDataURL('image/png');
}

export function useFaviconProgress(t: Timer | undefined, now: number) {
  const original = useRef<string | null>(null);
  const last = useRef('');

  const active = t && t.state !== 'done' && t.type !== 'stopwatch' ? t : undefined;
  const bucket = active ? Math.floor(progress(active, now) * STEPS) : -1;
  const isBreak = active ? currentStep(active)?.kind === 'break' : false;
  const sig = active ? `${active.id}:${active.state}:${bucket}:${isBreak}` : '';

  useEffect(() => {
    const link = iconLink();
    if (!link) return;
    if (original.current == null) original.current = link.href;
    if (sig === last.current) return;
    last.current = sig;
    if (!active) {
      restore(link, original.current);
      return;
    }
    const url = draw(bucket / STEPS, active.state, isBreak);
    if (url) {
      link.type = 'image/png';
      link.href = url;
    }
    // `active` and `bucket` are captured through `sig`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  useEffect(
    () => () => {
      const link = iconLink();
      if (link && original.current) restore(link, original.current);
    },
    [],
  );
}
