// Where days fall on a timeline: whole months, a fixed width per day.

import { addDays, fromDateString, toDateString } from '@/lib/dates';
import { MONTH_SHORT_FORMAT } from '@/lib/format';
import { DAY_MS } from '@/lib/time';

/** YYYY-MM-DD, both included. */
export interface Dates {
  start: string;
  end: string;
}

export const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / DAY_MS);

export const shiftDate = (date: string, days: number) => toDateString(addDays(fromDateString(date), days));

export class TimelineScale {
  readonly origin: Date;
  readonly last: Date;
  readonly totalDays: number;
  readonly width: number;
  readonly months: { key: string; left: number; width: number; label: string }[] = [];

  /** The months that show `around` and every one of `spans`, plus `monthsAfter`. */
  constructor(readonly px: number, spans: Dates[], around: Dates, monthsAfter = 0) {
    const min = fromDateString(spans.reduce((date, span) => (span.start < date ? span.start : date), around.start));
    const max = fromDateString(spans.reduce((date, span) => (span.end > date ? span.end : date), around.end));
    this.origin = new Date(min.getFullYear(), min.getMonth(), 1);
    this.last = new Date(max.getFullYear(), max.getMonth() + 1 + monthsAfter, 0);
    this.totalDays = daysBetween(this.origin, this.last) + 1;
    this.width = this.totalDays * px;

    for (let month = this.origin; month <= this.last; ) {
      const next = new Date(month.getFullYear(), month.getMonth() + 1, 1);
      const showYear = month.getMonth() === 0 || month === this.origin;
      this.months.push({
        key: toDateString(month),
        left: daysBetween(this.origin, month) * px,
        width: daysBetween(month, next) * px,
        label: `${MONTH_SHORT_FORMAT.format(month)}${showYear ? ` ${month.getFullYear()}` : ''}`,
      });
      month = next;
    }
  }

  /** The left edge of a day, in pixels. */
  x(date: string): number {
    return daysBetween(this.origin, fromDateString(date)) * this.px;
  }

  /** The middle of a day when the timeline shows it, else null. */
  middle(date: string): number | null {
    const x = this.x(date);
    return x >= 0 && x < this.width ? x + this.px / 2 : null;
  }

  /** From the start of one day to the end of another, at least a day wide. */
  bar({ start, end }: Dates) {
    const left = this.x(start);
    return { left, width: Math.max(this.px, this.x(end) - left + this.px) };
  }

  /** Scroll position with `date` a third of the way into `el`, beside the fixed name column. */
  scrollTo(date: string, el: HTMLElement, nameColumn: number): number {
    return Math.max(0, this.x(date) - (el.clientWidth - nameColumn) / 3);
  }
}
