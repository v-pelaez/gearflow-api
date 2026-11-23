export type ReturnCondition = 'OK' | 'DAMAGED';

const DAY_MS = 86_400_000;

/** Date-only arithmetic: every value is a UTC midnight, so no timezone or DST drift. */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

export interface BlockedRange {
  blockedFrom: Date;
  /** Exclusive upper bound, matching the half-open daterange of the exclusion constraint. */
  blockedUntil: Date;
}

/** E.g. 01..03 with 2 maintenance days blocks [01, 06). */
export function computeBlockedRange(
  startDate: Date,
  endDate: Date,
  maintenanceDays: number,
): BlockedRange {
  return { blockedFrom: startDate, blockedUntil: addDays(endDate, 1 + maintenanceDays) };
}

export function computeExpectedEndAt(
  returnCondition: ReturnCondition,
  blockedUntil: Date,
  today: Date,
  maintenanceDays: number,
): Date {
  if (returnCondition === 'OK') return blockedUntil;
  return addDays(today, Math.max(maintenanceDays, 1));
}

export function requiresMaintenance(
  maintenanceDays: number,
  returnCondition: ReturnCondition,
): boolean {
  return returnCondition === 'DAMAGED' || maintenanceDays > 0;
}
