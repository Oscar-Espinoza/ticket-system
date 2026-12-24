// Shared pieces of the hand-drawn SVG charts. Measure the wrapper with <div bind:clientWidth={width}>
// and draw nothing while it is 0.

export const CHART_MARGIN = { top: 8, right: 8, bottom: 22, left: 32 };

export type SwatchKind = 'line' | 'dashed' | 'area' | 'bar';

/** A rounded max and 3–5 evenly spaced ticks from 0. */
export function niceScale(max: number): { max: number; ticks: number[] } {
  if (!(max > 0)) return { max: 1, ticks: [0, 1] };
  const rough = max / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? 10 * pow;
  const niceStep = step < 1 && max >= 1 ? 1 : step;
  const top = Math.ceil(max / niceStep) * niceStep;
  const ticks: number[] = [];
  for (let v = 0; v <= top + niceStep / 2; v += niceStep) ticks.push(Number(v.toFixed(6)));
  return { max: top, ticks };
}

/** Pick up to `max` evenly spaced indexes (always the first and last). */
export function tickIndexes(count: number, max = 6): number[] {
  if (count <= max) return Array.from({ length: count }, (_, i) => i);
  const step = (count - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => Math.round(i * step));
}

/** A bar with 4px-rounded top corners standing on its lower edge. */
export function barPath(x: number, y: number, width: number, height: number): string {
  if (height < 0.5) return '';
  const r = Math.min(4, width / 2, height);
  const right = x + width;
  return `M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${right - r}Q${right},${y} ${right},${y + r}V${y + height}Z`;
}

/**
 * The data index under the pointer or chosen with the keyboard: ←/→ step, Home/End jump,
 * Esc clears, focus starts at the last one. Spread `handlers` on the focusable wrapper.
 */
export class ActiveIndex {
  active = $state<number | null>(null);
  #count: () => number;
  #indexAt: (x: number) => number;

  /** `indexAt` turns a distance from the left edge into an index; it may fall outside the data. */
  constructor(count: () => number, indexAt: (x: number) => number) {
    this.#count = count;
    this.#indexAt = indexAt;
  }

  #set(index: number) {
    const count = this.#count();
    this.active = count === 0 ? null : Math.max(0, Math.min(count - 1, index));
  }

  #clear = () => {
    this.active = null;
  };

  handlers = {
    onpointermove: (event: PointerEvent & { currentTarget: EventTarget & Element }) =>
      this.#set(this.#indexAt(event.clientX - event.currentTarget.getBoundingClientRect().left)),
    onpointerleave: this.#clear,
    onblur: this.#clear,
    onfocus: () => this.#set(this.active ?? Infinity),
    onkeydown: (event: KeyboardEvent) => {
      const { active } = this;
      if (event.key === 'Escape') return this.#clear();
      if (event.key === 'ArrowRight') this.#set((active ?? -1) + 1);
      else if (event.key === 'ArrowLeft') this.#set((active ?? Infinity) - 1);
      else if (event.key === 'Home') this.#set(0);
      else if (event.key === 'End') this.#set(Infinity);
      else return;
      event.preventDefault();
    },
  };
}
