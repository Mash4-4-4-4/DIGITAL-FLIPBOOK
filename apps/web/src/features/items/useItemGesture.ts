import { useCallback } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { Item } from '@scrapbook/shared';
import { clamp, snapAngle } from '../../lib/geometry';
import { markGestureEnded } from '../book/useBookState';

interface GestureSample {
  ox: number;
  oy: number;
  dist: number;
  ang: number;
  two: boolean;
  x: number;
  y: number;
  w: number;
  angle: number;
}

/**
 * Handles freeform item gestures with window-level pointer listeners (no pointer capture):
 * - Single pointer drag moves the item (clamped 4..96%) and drops across visible pages.
 * - Corner handle drag resizes (5..100%) and rotates together (snaps within 4 deg of 0).
 * - Two-finger pinch + twist scales, rotates, and moves by the midpoint.
 * Inputs: current `item`, `onChange` (live state update), `onCommit` (persist on release).
 * Thresholds: movement < 6 px counts as a tap; completed gesture suppresses clicks for 50 ms.
 */
export function useItemGesture(
  item: Item,
  onChange: (next: Item) => void,
  onCommit: (next: Item) => void,
) {
  return useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (!event.isPrimary || event.button !== 0) return;
      event.stopPropagation();

      const itemEl = event.currentTarget;
      const pageEl = itemEl.closest('[data-page]') as HTMLElement | null;
      const pageRect = pageEl?.getBoundingClientRect();
      if (!pageRect || !pageRect.width || !pageRect.height) return;

      const corner = (event.target as HTMLElement).dataset.corner;
      const pts = new Map<number, PointerEvent>([[event.pointerId, event.nativeEvent]]);
      let current: Item = { ...item };
      let from: GestureSample;
      let moved = false;

      const read = (): Omit<GestureSample, 'x' | 'y' | 'w' | 'angle'> => {
        const [a, b] = [...pts.values()];
        let ox = a.clientX;
        let oy = a.clientY;
        let dist = 0;
        let ang = 0;
        if (b) {
          ox = (a.clientX + b.clientX) / 2;
          oy = (a.clientY + b.clientY) / 2;
          dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
          ang = Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX);
        } else if (corner) {
          const r = itemEl.getBoundingClientRect();
          ox = r.left + r.width / 2;
          oy = r.top + r.height / 2;
          dist = Math.hypot(a.clientX - ox, a.clientY - oy);
          ang = Math.atan2(a.clientY - oy, a.clientX - ox);
        }
        return { ox, oy, dist, ang: (ang * 180) / Math.PI, two: Boolean(b) };
      };

      const captureStart = () => {
        from = { ...read(), x: current.x, y: current.y, w: current.w, angle: current.angle };
      };
      captureStart();

      const onDown = (ev: PointerEvent) => {
        if (pts.size < 2 && !pts.has(ev.pointerId)) {
          pts.set(ev.pointerId, ev);
          moved = true;
          captureStart();
        }
      };

      const onMove = (ev: PointerEvent) => {
        if (!pts.has(ev.pointerId)) return;
        pts.set(ev.pointerId, ev);
        if (!moved && Math.hypot(ev.clientX - event.clientX, ev.clientY - event.clientY) < 6) return;
        moved = true;
        const now = read();
        const next: Item = { ...current, order: Date.now() };
        if (now.two || corner) {
          next.w = clamp((from.w * now.dist) / (from.dist || 1), 5, 100);
          next.angle = snapAngle(Math.round(from.angle + now.ang - from.ang));
        }
        if (now.two || !corner) {
          next.x = clamp(from.x + ((now.ox - from.ox) / pageRect.width) * 100, 4, 96);
          next.y = clamp(from.y + ((now.oy - from.oy) / pageRect.height) * 100, 4, 96);
        }
        current = next;
        onChange(next);
      };

      const cleanup = () => {
        window.removeEventListener('pointerdown', onDown);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      const onUp = (ev: PointerEvent) => {
        if (!pts.delete(ev.pointerId)) return;
        if (pts.size > 0) {
          captureStart();
          return;
        }
        cleanup();
        if (!moved) return;

        let finalItem: Item = { ...current, order: Date.now() };
        if (!corner && ev.type === 'pointerup') {
          const targetPage = document
            .elementsFromPoint(ev.clientX, ev.clientY)
            .map(node => (node as HTMLElement).closest('[data-page]'))
            .find(Boolean) as HTMLElement | null;
          if (targetPage && targetPage !== pageEl && targetPage.dataset.page) {
            const targetRect = targetPage.getBoundingClientRect();
            finalItem = {
              ...finalItem,
              page: Number(targetPage.dataset.page),
              x: clamp(((ev.clientX - targetRect.left) / targetRect.width) * 100, 4, 96),
              y: clamp(((ev.clientY - targetRect.top) / targetRect.height) * 100, 4, 96),
            };
          }
        }
        onCommit(finalItem);
        markGestureEnded();
      };

      window.addEventListener('pointerdown', onDown);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [item, onChange, onCommit],
  );
}
