-- Add customer account binding fields to issued licenses.
ALTER TABLE "license_keys"
ADD COLUMN IF NOT EXISTS "bound_email" TEXT,
ADD COLUMN IF NOT EXISTS "bound_profile_id" UUID;
