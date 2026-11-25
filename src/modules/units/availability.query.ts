import { Prisma } from '../../generated/prisma/client';
import type { UnitStatus } from '../../generated/prisma/enums';

export interface AvailableUnitsOptions {
  /** Units the caller already holds or has ruled out. */
  excludeUnitIds?: readonly string[];
}

export interface AvailableUnitRow {
  id: string;
  modelId: string;
  serialNumber: string;
  status: UnitStatus;
  maintenanceDays: number;
}

/**
 * One statement decides availability. The busy window is half-open and widened by the model's
 * maintenanceDays so a unit is never offered when its cool-down would collide with the next booking.
 * Open maintenance only blocks while it is still running at `from`.
 */
export function availableUnitsQuery(
  from: string,
  to: string,
  modelId?: string,
  options: AvailableUnitsOptions = {},
): Prisma.Sql {
  const exclude = options.excludeUnitIds ?? [];
  return Prisma.sql`
    SELECT u.id, u.model_id AS "modelId", u.serial_number AS "serialNumber",
           u.status, m.maintenance_days AS "maintenanceDays"
    FROM equipment_units u
    JOIN equipment_models m ON m.id = u.model_id
    WHERE u.status <> 'RETIRED'
      ${modelId ? Prisma.sql`AND u.model_id = ${modelId}::uuid` : Prisma.empty}
      ${exclude.length > 0 ? Prisma.sql`AND u.id <> ALL(${[...exclude]}::uuid[])` : Prisma.empty}
      AND NOT EXISTS (
        SELECT 1 FROM maintenance_logs ml
        WHERE ml.equipment_unit_id = u.id
          AND ml.status = 'OPEN'
          AND ml.expected_end_at > ${from}::date
      )
      AND NOT EXISTS (
        SELECT 1 FROM rental_order_items i
        WHERE i.equipment_unit_id = u.id
          AND i.is_active = true
          AND daterange(i.blocked_from, i.blocked_until, '[)')
              && daterange(${from}::date, ${to}::date + 1 + m.maintenance_days, '[)')
      )
    ORDER BY u.serial_number`;
}
