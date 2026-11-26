import { ConflictException, NotFoundException } from '@nestjs/common';
import { extractSqlState, PG_EXCLUSION_VIOLATION } from '../../../common/filters/postgres-error';
import { Prisma } from '../../../generated/prisma/client';
import { availableUnitsQuery, type AvailableUnitRow } from '../../units/availability.query';

export interface AllocationLine {
  modelId: string;
  quantity: number;
}

export interface Shortage {
  modelId: string;
  requested: number;
  available: number;
}

export interface AllocationRequest {
  /** Inclusive dates as YYYY-MM-DD. */
  startDate: string;
  endDate: string;
  lines: readonly AllocationLine[];
  /** Units that must not be picked, e.g. the ones an order already holds when only the lost ones are re-allocated. */
  excludeUnitIds?: readonly string[];
}

export interface LineAllocation {
  modelId: string;
  unitIds: string[];
}

export interface BestFitCandidate {
  id: string;
  serialNumber: string;
  /** End (YYYY-MM-DD) of the latest active booking finishing on or before the start date; null if never booked. */
  lastBookingEnd: string | null;
}

/**
 * Best fit packs bookings back to back: the unit whose previous booking ended closest to the start
 * goes first, which leaves long free stretches on other units for future long rentals.
 * Never-booked units go last so fresh stock is not fragmented; ties break by serial number.
 */
export function sortBestFit<T extends BestFitCandidate>(candidates: readonly T[]): T[] {
  return [...candidates].sort((a, b) => {
    if (a.lastBookingEnd !== b.lastBookingEnd) {
      if (a.lastBookingEnd === null) return 1;
      if (b.lastBookingEnd === null) return -1;
      // ISO dates compare correctly as strings.
      return a.lastBookingEnd < b.lastBookingEnd ? 1 : -1;
    }
    return a.serialNumber < b.serialNumber ? -1 : a.serialNumber > b.serialNumber ? 1 : 0;
  });
}

/** Sums quantities per model so a model repeated across lines is checked against its total. */
export function totalsByModel(lines: readonly AllocationLine[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const line of lines)
    totals.set(line.modelId, (totals.get(line.modelId) ?? 0) + line.quantity);
  return totals;
}

export function computeShortages(
  requested: ReadonlyMap<string, number>,
  available: ReadonlyMap<string, number>,
): Shortage[] {
  const shortages: Shortage[] = [];
  for (const [modelId, count] of requested) {
    const have = available.get(modelId) ?? 0;
    if (have < count) shortages.push({ modelId, requested: count, available: have });
  }
  return shortages;
}

/**
 * Serialises allocations per model. A draft reserves nothing, so SKIP LOCKED would hide candidates from
 * concurrent requests and report a false shortage; waiting here and reading availability in a later
 * statement (READ COMMITTED takes a fresh snapshot per statement) avoids both that and stale reads.
 * Models are locked in sorted order so multi-model requests cannot deadlock.
 */
export async function lockModelUnits(
  tx: Prisma.TransactionClient,
  modelIds: readonly string[],
): Promise<void> {
  for (const modelId of [...modelIds].sort()) {
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM equipment_units WHERE model_id = ${modelId}::uuid ORDER BY id FOR UPDATE`,
    );
  }
}

/**
 * All-or-nothing: either every line gets its units or a 409 lists every short model.
 * Each model's unit rows are locked first (see lockModelUnits) and availability is read afterwards in a
 * separate statement, so a waiter sees what the previous holder committed. The exclusion constraint stays
 * the final arbiter (see retryOnExclusionViolation).
 */
export async function allocateUnits(
  tx: Prisma.TransactionClient,
  request: AllocationRequest,
): Promise<LineAllocation[]> {
  const requested = totalsByModel(request.lines);
  // Sorted so concurrent multi-model requests lock rows in the same order and cannot deadlock.
  const modelIds = [...requested.keys()].sort();

  const known = await tx.equipmentModel.findMany({
    where: { id: { in: modelIds } },
    select: { id: true },
  });
  const knownIds = new Set(known.map((m) => m.id));
  const unknown = modelIds.find((id) => !knownIds.has(id));
  if (unknown) throw new NotFoundException(`Equipment model ${unknown} not found`);

  await lockModelUnits(tx, modelIds);

  const pools = new Map<string, string[]>();
  for (const modelId of modelIds) {
    const rows = await tx.$queryRaw<AvailableUnitRow[]>(
      availableUnitsQuery(request.startDate, request.endDate, modelId, {
        excludeUnitIds: request.excludeUnitIds,
      }),
    );
    const lastEnds = await lastBookingEnds(
      tx,
      rows.map((r) => r.id),
      request.startDate,
    );
    const ordered = sortBestFit(
      rows.map((r) => ({
        id: r.id,
        serialNumber: r.serialNumber,
        lastBookingEnd: lastEnds.get(r.id) ?? null,
      })),
    );
    pools.set(
      modelId,
      ordered.map((c) => c.id),
    );
  }

  const available = new Map([...pools].map(([modelId, ids]) => [modelId, ids.length]));
  const shortages = computeShortages(requested, available);
  if (shortages.length > 0) {
    throw new ConflictException({ message: 'Insufficient availability', shortages });
  }

  return request.lines.map((line) => ({
    modelId: line.modelId,
    unitIds: (pools.get(line.modelId) as string[]).splice(0, line.quantity),
  }));
}

async function lastBookingEnds(
  tx: Prisma.TransactionClient,
  unitIds: readonly string[],
  startDate: string,
): Promise<Map<string, string>> {
  if (unitIds.length === 0) return new Map();
  const rows = await tx.$queryRaw<{ unitId: string; lastEnd: string }[]>(Prisma.sql`
    SELECT equipment_unit_id AS "unitId", to_char(max(blocked_until), 'YYYY-MM-DD') AS "lastEnd"
    FROM rental_order_items
    WHERE equipment_unit_id = ANY(${[...unitIds]}::uuid[])
      AND is_active = true
      AND blocked_until <= ${startDate}::date
    GROUP BY equipment_unit_id`);
  return new Map(rows.map((r) => [r.unitId, r.lastEnd]));
}

/**
 * Re-runs `work` once when the exclusion constraint (23P01) rejects it: a concurrent writer won the
 * race, and a fresh attempt re-reads availability. `work` must open its own transaction because a
 * failed statement aborts the one it ran in.
 */
export async function retryOnExclusionViolation<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (extractSqlState(err) !== PG_EXCLUSION_VIOLATION) throw err;
    return work();
  }
}
