import {
  assertTransition,
  InvalidTransitionError,
  RENTAL_TRANSITIONS,
  type RentalOrderStatus,
} from './rental-transitions';

const ALL = Object.keys(RENTAL_TRANSITIONS) as RentalOrderStatus[];

describe('rental transitions', () => {
  const valid: [RentalOrderStatus, RentalOrderStatus][] = [
    ['DRAFT', 'CONFIRMED'],
    ['DRAFT', 'CANCELLED'],
    ['CONFIRMED', 'PREPARING'],
    ['CONFIRMED', 'CANCELLED'],
    ['PREPARING', 'DISPATCHED'],
    ['DISPATCHED', 'RETURNED'],
  ];

  it.each(valid)('allows %s -> %s', (from, to) => {
    expect(() => assertTransition(from, to)).not.toThrow();
  });

  const invalid = ALL.flatMap((from) =>
    ALL.filter((to) => !valid.some(([f, t]) => f === from && t === to)).map(
      (to) => [from, to] as [RentalOrderStatus, RentalOrderStatus],
    ),
  );

  it.each(invalid)('rejects %s -> %s', (from, to) => {
    expect(() => assertTransition(from, to)).toThrow(InvalidTransitionError);
    expect(() => assertTransition(from, to)).toThrow(`${from} -> ${to}`);
  });

  it('treats RETURNED and CANCELLED as terminal', () => {
    expect(RENTAL_TRANSITIONS.RETURNED).toEqual([]);
    expect(RENTAL_TRANSITIONS.CANCELLED).toEqual([]);
  });
});
