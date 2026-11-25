-- Prisma cannot express these; they are the database-level guarantees the domain relies on.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "rental_orders"
  ADD CONSTRAINT "rental_orders_dates_check" CHECK (start_date <= end_date);

ALTER TABLE "equipment_models"
  ADD CONSTRAINT "equipment_models_maintenance_days_check" CHECK (maintenance_days >= 0);

ALTER TABLE "demo_state"
  ADD CONSTRAINT "demo_state_single_row_check" CHECK (id = 1);

-- Half-open [blocked_from, blocked_until) so back-to-back bookings of one unit are allowed.
ALTER TABLE "rental_order_items"
  ADD CONSTRAINT "no_overlapping_active_unit_bookings"
  EXCLUDE USING gist (
    equipment_unit_id WITH =,
    daterange(blocked_from, blocked_until, '[)') WITH &&
  ) WHERE (is_active = true);
