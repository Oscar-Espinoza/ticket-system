import { afterEach, describe, expect, it, vi } from 'vitest';
import { cycleStatus, fromDateInput, lastDay, toDateInput } from '@/lib/cycle-utils';
import { fromDateString, isDateString, toDateString, weekRange } from '@/lib/date-strings';
import { searchFollowUp } from '@/lib/issue-filtering';

afterEach(() => vi.unstubAllEnvs());

describe('planning dates', () => {
  it.each(['America/New_York', 'Asia/Tokyo'])('uses UTC cycle edges and local calendar dates in %s', (zone) => {
    vi.stubEnv('TZ', zone);
    const instant = new Date('2026-03-08T01:00:00Z');
    expect(toDateString(instant)).toBe(zone === 'Asia/Tokyo' ? '2026-03-08' : '2026-03-07');
    const cycle = {
      name: null, number: 1, completedAt: null,
      startsAt: fromDateInput('2026-03-08'), endsAt: fromDateInput('2026-03-09'),
    };
    expect(cycleStatus(cycle, instant)).toBe('current');
    expect(cycleStatus(cycle, cycle.endsAt)).toBe('past');
    expect(toDateInput(lastDay(cycle))).toBe('2026-03-08');
    expect(weekRange('2026-03-08', 1)).toEqual(['2026-03-09', '2026-03-15']);
    expect(searchFollowUp('>2026-03-08')).toEqual({ from: '2026-03-09' });
  });

  it('preserves four-digit years for accepted dates and exclusive follow-up filters', () => {
    expect(isDateString('0999-12-30')).toBe(true);
    expect(toDateString(fromDateString('0999-12-30'))).toBe('0999-12-30');
    expect(searchFollowUp('>0999-12-30')).toEqual({ from: '0999-12-31' });
    expect(isDateString('2026-02-29')).toBe(false);
  });

  it('rejects inherited object keys and keeps out-of-range comparisons empty', () => {
    expect.soft(searchFollowUp('__proto__')).toBeNull();
    const bounds = searchFollowUp('>9999-12-31');
    if (!bounds || typeof bounds !== 'object') throw new Error('expected explicit bounds');
    expect(bounds.from && bounds.to && bounds.from > bounds.to).toBe(true);
  });

  it('applies follow-up comparisons to calendar labels even across a time zone date skip', () => {
    vi.stubEnv('TZ', 'Pacific/Apia');
    expect(searchFollowUp('>2011-12-29')).toEqual({ from: '2011-12-30' });
    expect(searchFollowUp('<2011-12-31')).toEqual({ to: '2011-12-30' });
  });
});
