// Moving a timeline bar by its middle or one edge, with the mouse or the arrow keys.

import { fromDateString } from '@/lib/dates';
import { daysBetween, shiftDate, type Dates } from './scale';

export type DragMode = 'move' | 'start' | 'end';

interface Drag extends Dates {
  id: string;
  mode: DragMode;
  originX: number;
  /** The dates before the drag; `start` and `end` follow the pointer. */
  from: Dates;
  moved: boolean;
}

interface BarDragOptions<Item extends { id: string }> {
  datesOf: (item: Item) => Dates;
  editable: (item: Item) => boolean;
  /** Pressed without moving, or Enter. */
  open: (item: Item) => void;
  save: (item: Item, dates: Dates, mode: DragMode) => void;
  /** The dates after dragging `dx` pixels. */
  drag: (from: Dates, dx: number, mode: DragMode, item: Item) => Dates;
  /** How far an arrow key moves a bar; with Shift only its end, which stays `minDays` after the start. */
  step: number;
  minDays: number;
}

/**
 * Create it in a component's setup, then spread `bar(item)` on each bar and
 * `edge(item, 'start' | 'end')` on its handles. Esc cancels a drag.
 */
export class BarDrag<Item extends { id: string }> {
  // `#pressed` also follows a press on a bar that can't move: still a click.
  #pressed: Drag | null = null;
  #live = $state.raw<Drag | null>(null);
  readonly #dragging = $derived(this.#live !== null);

  constructor(private readonly options: BarDragOptions<Item>) {
    $effect(() => {
      if (!this.#dragging) return;
      const onKey = (event: KeyboardEvent) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        this.#cancel();
      };
      window.addEventListener('keydown', onKey, true);
      return () => window.removeEventListener('keydown', onKey, true);
    });
  }

  /** The drag in progress on this bar. */
  of(item: Item): Readonly<Drag> | null {
    return this.#live?.id === item.id ? this.#live : null;
  }

  bar(item: Item) {
    return {
      onpointerdown: (event: PointerEvent) => this.#press(event, item, 'move'),
      onpointermove: (event: PointerEvent) => this.#move(event, item),
      onpointerup: (event: PointerEvent) => this.#release(event, item),
      onpointercancel: () => this.#cancel(),
      onkeydown: (event: KeyboardEvent) => this.#key(event, item),
    };
  }

  edge(item: Item, mode: 'start' | 'end') {
    return { onpointerdown: (event: PointerEvent) => this.#press(event, item, mode) };
  }

  #cancel() {
    this.#pressed = null;
    this.#live = null;
  }

  #press(event: PointerEvent, item: Item, mode: DragMode) {
    if (event.button !== 0) return;
    event.stopPropagation();
    const from = this.options.datesOf(item);
    this.#pressed = { id: item.id, mode, originX: event.clientX, from, start: from.start, end: from.end, moved: false };
    if (!this.options.editable(item)) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.#live = this.#pressed;
  }

  #move(event: PointerEvent, item: Item) {
    if (!this.#pressed || !this.#live) return;
    const { from, mode, originX, moved } = this.#pressed;
    const dx = event.clientX - originX;
    this.#pressed = { ...this.#pressed, ...this.options.drag(from, dx, mode, item), moved: moved || Math.abs(dx) > 3 };
    this.#live = this.#pressed;
  }

  #release(event: PointerEvent, item: Item) {
    const drag = this.#pressed;
    this.#cancel();
    if (drag?.id !== item.id) return;
    if (!drag.moved && Math.abs(event.clientX - drag.originX) <= 3) this.options.open(item);
    else if (this.options.editable(item)) this.options.save(item, drag, drag.mode);
  }

  #key(event: KeyboardEvent, item: Item) {
    const { open, editable, datesOf, save, step, minDays } = this.options;
    if (event.key === 'Enter') {
      event.preventDefault();
      open(item);
      return;
    }
    if (!editable(item) || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    const days = event.key === 'ArrowLeft' ? -step : step;
    const { start, end } = datesOf(item);
    const nextEnd = shiftDate(end, days);
    if (!event.shiftKey) save(item, { start: shiftDate(start, days), end: nextEnd }, 'move');
    else if (daysBetween(fromDateString(start), fromDateString(nextEnd)) >= minDays) save(item, { start, end: nextEnd }, 'end');
  }
}
