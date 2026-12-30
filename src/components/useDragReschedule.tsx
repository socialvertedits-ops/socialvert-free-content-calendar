import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical } from 'lucide-react';

/**
 * Drag-to-reschedule that works with a mouse, a pen and a finger.
 *
 * The browser's built-in drag and drop does not fire on touch screens, so
 * this uses pointer events instead:
 *   - mouse / pen: the drag starts after the pointer moves a few pixels
 *   - touch: press and hold for a moment, then move (so normal scrolling
 *     still works when you swipe over an item)
 *
 * Drop targets are any element carrying a `data-drop-date="YYYY-MM-DD"`
 * attribute. The item under the pointer is found with elementFromPoint.
 */

const MOUSE_SLOP = 6;
const TOUCH_SLOP = 10;
const LONG_PRESS_MS = 320;
const EDGE = 72;
const EDGE_TRAVEL = 24;
const SCROLL_SPEED = 14;

interface Pending {
  id: string;
  label: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  touch: boolean;
  active: boolean;
  timer: number;
  frame: number;
}

export interface DragApi {
  /** Id of the item being dragged, or null. */
  draggingId: string | null;
  /** Date currently under the pointer, or null. */
  overDate: string | null;
  /** Spread onto a draggable element. */
  dragProps(id: string, label: string): {
    onPointerDown(event: React.PointerEvent): void;
    onContextMenu(event: React.MouseEvent): void;
    onDragStart(event: React.DragEvent): void;
  };
  /** Render once; shows the floating preview while dragging. */
  ghost: ReactNode;
}

function dateUnderPoint(x: number, y: number): string | null {
  const el = document.elementFromPoint(x, y);
  const target = el?.closest<HTMLElement>('[data-drop-date]');
  return target?.dataset.dropDate ?? null;
}

export function useDragReschedule(onDrop: (id: string, date: string) => void): DragApi {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [overDate, setOverDate] = useState<string | null>(null);

  const pending = useRef<Pending | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const onDropRef = useRef(onDrop);
  onDropRef.current = onDrop;
  const listeners = useRef<(() => void) | null>(null);

  const positionGhost = (x: number, y: number) => {
    const ghost = ghostRef.current;
    if (ghost) ghost.style.transform = `translate3d(${x + 12}px, ${y + 14}px, 0)`;
  };

  const finish = useCallback((drop: boolean) => {
    const p = pending.current;
    pending.current = null;
    listeners.current?.();
    listeners.current = null;
    if (!p) return;
    window.clearTimeout(p.timer);
    cancelAnimationFrame(p.frame);
    if (p.active) {
      document.body.classList.remove('is-dragging');
      const date = drop ? dateUnderPoint(p.x, p.y) : null;
      // Releasing the mouse produces a click on whatever is underneath.
      // Swallow that one click so a drop never opens an editor.
      const swallow = (event: MouseEvent) => {
        event.stopPropagation();
        event.preventDefault();
      };
      window.addEventListener('click', swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener('click', swallow, true), 350);
      setDraggingId(null);
      setOverDate(null);
      if (date) onDropRef.current(p.id, date);
    }
  }, []);

  const activate = useCallback((p: Pending) => {
    if (pending.current !== p || p.active) return;
    p.active = true;
    document.body.classList.add('is-dragging');
    window.getSelection()?.removeAllRanges();
    if (p.touch) navigator.vibrate?.(12);
    setLabel(p.label);
    setDraggingId(p.id);
    setOverDate(dateUnderPoint(p.x, p.y));
    requestAnimationFrame(() => positionGhost(p.x, p.y));

    // Scroll the page when the pointer is carried to the top or bottom edge.
    // Only once it has travelled towards that edge: an item that simply
    // starts out near the edge must not make the page run away.
    const tick = () => {
      if (pending.current !== p) return;
      if (p.y < EDGE && p.startY - p.y > EDGE_TRAVEL) window.scrollBy(0, -SCROLL_SPEED);
      else if (p.y > window.innerHeight - EDGE && p.y - p.startY > EDGE_TRAVEL) {
        window.scrollBy(0, SCROLL_SPEED);
      }
      setOverDate(dateUnderPoint(p.x, p.y));
      p.frame = requestAnimationFrame(tick);
    };
    p.frame = requestAnimationFrame(tick);
  }, []);

  const begin = useCallback(
    (id: string, itemLabel: string, event: React.PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      // Buttons inside a card (edit, duplicate, delete) are not drag handles.
      if ((event.target as Element).closest?.('[data-no-drag]')) return;
      if (pending.current) return;
      const touch = event.pointerType === 'touch';
      const p: Pending = {
        id,
        label: itemLabel,
        startX: event.clientX,
        startY: event.clientY,
        x: event.clientX,
        y: event.clientY,
        touch,
        active: false,
        timer: 0,
        frame: 0,
      };
      pending.current = p;
      if (touch) p.timer = window.setTimeout(() => activate(p), LONG_PRESS_MS);

      const onMove = (e: PointerEvent) => {
        p.x = e.clientX;
        p.y = e.clientY;
        if (!p.active) {
          const distance = Math.hypot(p.x - p.startX, p.y - p.startY);
          if (touch) {
            // Moving before the hold completes means the visitor is scrolling.
            if (distance > TOUCH_SLOP) finish(false);
          } else if (distance > MOUSE_SLOP) {
            activate(p);
          }
          return;
        }
        positionGhost(p.x, p.y);
      };
      const onUp = () => finish(true);
      const onCancel = () => finish(false);
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') finish(false);
      };
      // Once a touch drag is active, stop the page from panning underneath.
      const onTouchMove = (e: TouchEvent) => {
        if (p.active && e.cancelable) e.preventDefault();
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('keydown', onKey);
      window.addEventListener('blur', onCancel);
      document.addEventListener('touchmove', onTouchMove, { passive: false });
      listeners.current = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('keydown', onKey);
        window.removeEventListener('blur', onCancel);
        document.removeEventListener('touchmove', onTouchMove);
      };
    },
    [activate, finish],
  );

  useEffect(() => () => finish(false), [finish]);

  const dragProps = useCallback<DragApi['dragProps']>(
    (id, itemLabel) => ({
      onPointerDown: (event) => begin(id, itemLabel, event),
      // A long press on Android would otherwise open the context menu.
      onContextMenu: (event) => {
        if (pending.current?.touch) event.preventDefault();
      },
      // Turn off the native HTML drag so it cannot compete with this one.
      onDragStart: (event) => event.preventDefault(),
    }),
    [begin],
  );

  const ghost = draggingId
    ? createPortal(
        <div
          ref={ghostRef}
          className="pointer-events-none fixed top-0 left-0 z-[70] flex max-w-[220px] items-center gap-1.5 rounded-xl bg-brand-600 px-3 py-2 text-[13px] font-semibold text-white shadow-pop"
          style={{ transform: 'translate3d(-999px, -999px, 0)' }}
          aria-hidden
        >
          <GripVertical className="size-3.5 shrink-0 opacity-70" />
          <span className="truncate">{label}</span>
        </div>,
        document.body,
      )
    : null;

  return { draggingId, overDate, dragProps, ghost };
}
