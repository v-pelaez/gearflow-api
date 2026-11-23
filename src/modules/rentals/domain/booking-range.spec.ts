import {
  addDays,
  computeBlockedRange,
  computeExpectedEndAt,
  requiresMaintenance,
} from './booking-range';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('computeBlockedRange', () => {
  it('blocks [01, 06) for 1..3 with 2 maintenance days', () => {
    expect(computeBlockedRange(d('2026-03-01'), d('2026-03-03'), 2)).toEqual({
      blockedFrom: d('2026-03-01'),
      blockedUntil: d('2026-03-06'),
    });
  });

  it('blocks [01, 04) with no maintenance days', () => {
    expect(computeBlockedRange(d('2026-03-01'), d('2026-03-03'), 0).blockedUntil).toEqual(
      d('2026-03-04'),
    );
  });

  it('handles a single-day rental and month/year rollover', () => {
    expect(computeBlockedRange(d('2026-12-31'), d('2026-12-31'), 1).blockedUntil).toEqual(
      d('2027-01-02'),
    );
  });

  it('does not drift across a DST change', () => {
    expect(addDays(d('2026-03-28'), 3)).toEqual(d('2026-03-31'));
    expect(addDays(d('2026-10-24'), 3)).toEqual(d('2026-10-27'));
  });
});

describe('computeExpectedEndAt', () => {
  const blockedUntil = d('2026-03-06');
  const today = d('2026-03-04');

  it('uses blockedUntil when the unit returns OK', () => {
    expect(computeExpectedEndAt('OK', blockedUntil, today, 2)).toEqual(blockedUntil);
  });

  it('uses today + maintenanceDays when DAMAGED', () => {
    expect(computeExpectedEndAt('DAMAGED', blockedUntil, today, 3)).toEqual(d('2026-03-07'));
  });

  it('uses at least one day when DAMAGED with zero maintenance days', () => {
    expect(computeExpectedEndAt('DAMAGED', blockedUntil, today, 0)).toEqual(d('2026-03-05'));
  });
});

describe('requiresMaintenance', () => {
  it('is false for OK with 0 days', () => {
    expect(requiresMaintenance(0, 'OK')).toBe(false);
  });
  it('is true for OK with more than 0 days', () => {
    expect(requiresMaintenance(2, 'OK')).toBe(true);
  });
  it('is true for DAMAGED regardless of days', () => {
    expect(requiresMaintenance(0, 'DAMAGED')).toBe(true);
    expect(requiresMaintenance(2, 'DAMAGED')).toBe(true);
  });
});
