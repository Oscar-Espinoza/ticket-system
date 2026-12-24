import { formatDate, formatNumber, m } from '@/lib/i18n';

/** One decimal, in the current language's number format. */
export const fixed1 = (value: number) =>
  formatNumber(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** 1, 2, 5 × 10ⁿ ceiling, so gridlines land on round numbers. */
export function niceMax(value: number): number {
  if (value <= 4) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * magnitude >= value) ?? 10;
  return step * magnitude;
}

/** "Mar 4" for a YYYY-MM-DD week start. */
export function formatWeek(week: string): string {
  return formatDate(`${week}T00:00:00Z`, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** 5h · 2.5d · 3.1w */
export function formatHours(hours: number | null): string {
  if (hours === null) return '—';
  if (hours < 24) return m.editor_days_hours({ n: Math.max(1, Math.round(hours)) });
  const days = hours / 24;
  if (days < 14) return m.editor_days_days({ n: days < 10 ? fixed1(days) : Math.round(days) });
  return m.editor_days_weeks({ n: fixed1(days / 7) });
}
