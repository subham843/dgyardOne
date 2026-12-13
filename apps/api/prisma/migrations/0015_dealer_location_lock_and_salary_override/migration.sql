-- Migration 0015: Dealer GPS Location Lock & Manual Payroll Adjustment Lock
ALTER TABLE "dealer_addresses"
  ADD COLUMN IF NOT EXISTS "is_location_locked" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "location_locked_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "location_locked_by_id" UUID;

ALTER TABLE "staff_payslips"
  ADD COLUMN IF NOT EXISTS "is_manually_adjusted" BOOLEAN NOT NULL DEFAULT false;
