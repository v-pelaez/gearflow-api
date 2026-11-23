// String unions instead of the generated Prisma enums keep the domain free of runtime imports.
export type RentalOrderStatus =
  'DRAFT' | 'CONFIRMED' | 'PREPARING' | 'DISPATCHED' | 'RETURNED' | 'CANCELLED';

export const RENTAL_TRANSITIONS: Record<RentalOrderStatus, readonly RentalOrderStatus[]> = {
  DRAFT: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['DISPATCHED'],
  DISPATCHED: ['RETURNED'],
  RETURNED: [],
  CANCELLED: [],
};

export class InvalidTransitionError extends Error {
  constructor(
    readonly from: RentalOrderStatus,
    readonly to: RentalOrderStatus,
  ) {
    super(`Invalid rental order transition: ${from} -> ${to}`);
    this.name = 'InvalidTransitionError';
  }
}

export function canTransition(from: RentalOrderStatus, to: RentalOrderStatus): boolean {
  return RENTAL_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: RentalOrderStatus, to: RentalOrderStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}
