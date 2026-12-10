-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "LicensePlanTier" AS ENUM ('OFFLINE', 'CLOUD', 'HYBRID');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "LicenseBillingCycle" AS ENUM ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY', 'CUSTOM', 'PERPETUAL');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIAL', 'ACTIVE', 'GRACE', 'EXPIRED', 'SUSPENDED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "LicenseKeyStatus" AS ENUM ('ISSUED', 'ACTIVE', 'EXPIRED', 'REVOKED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AlterTable businesses
ALTER TABLE "businesses"
ADD COLUMN IF NOT EXISTS "plan_tier" "LicensePlanTier" NOT NULL DEFAULT 'CLOUD',
ADD COLUMN IF NOT EXISTS "billing_cycle" "LicenseBillingCycle" NOT NULL DEFAULT 'PERPETUAL',
ADD COLUMN IF NOT EXISTS "subscription_status" "SubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN IF NOT EXISTS "subscription_starts_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "subscription_expires_at" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "max_users" INTEGER NOT NULL DEFAULT 25,
ADD COLUMN IF NOT EXISTS "max_devices" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN IF NOT EXISTS "cloud_backup_enabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable profiles
ALTER TABLE "profiles"
ADD COLUMN IF NOT EXISTS "is_platform_admin" BOOLEAN NOT NULL DEFAULT false;

-- Promote primary seeded D.G.Yard Owner as Platform Admin (safe idempotent bootstrap)
UPDATE "profiles"
SET "is_platform_admin" = true
WHERE "mobile" = '8298955009'
   OR ("id" = (
     SELECT bm."profile_id"
     FROM "business_members" bm
     JOIN "roles" r ON r."id" = bm."role_id"
     WHERE r."code" = 'OWNER' AND bm."is_active" = true
     ORDER BY bm."created_at" ASC
     LIMIT 1
   ) AND NOT EXISTS (SELECT 1 FROM "profiles" WHERE "is_platform_admin" = true));

-- CreateTable platform_key_pairs
CREATE TABLE IF NOT EXISTS "platform_key_pairs" (
    "id" TEXT NOT NULL,
    "public_key_pem" TEXT NOT NULL,
    "private_key_pem" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_key_pairs_pkey" PRIMARY KEY ("id")
);

-- CreateTable license_keys
CREATE TABLE IF NOT EXISTS "license_keys" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "license_key" TEXT NOT NULL,
    "signed_token" TEXT NOT NULL,
    "plan_tier" "LicensePlanTier" NOT NULL DEFAULT 'CLOUD',
    "billing_cycle" "LicenseBillingCycle" NOT NULL DEFAULT 'YEARLY',
    "duration_days" INTEGER NOT NULL DEFAULT 365,
    "max_users" INTEGER NOT NULL DEFAULT 10,
    "max_devices" INTEGER NOT NULL DEFAULT 3,
    "bound_fingerprint" TEXT,
    "status" "LicenseKeyStatus" NOT NULL DEFAULT 'ISSUED',
    "activated_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "notes" TEXT,
    "created_by_profile_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_keys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "license_keys_license_key_key" ON "license_keys"("license_key");
CREATE INDEX IF NOT EXISTS "license_keys_business_id_status_idx" ON "license_keys"("business_id", "status");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "license_keys" ADD CONSTRAINT "license_keys_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateTable license_device_activations
CREATE TABLE IF NOT EXISTS "license_device_activations" (
    "id" UUID NOT NULL,
    "license_key_id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "machine_fingerprint" TEXT NOT NULL,
    "device_name" TEXT,
    "platform" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "activated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_verified_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_device_activations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "license_device_activations_license_key_id_machine_fingerprint_key" ON "license_device_activations"("license_key_id", "machine_fingerprint");
CREATE INDEX IF NOT EXISTS "license_device_activations_business_id_is_active_idx" ON "license_device_activations"("business_id", "is_active");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "license_device_activations" ADD CONSTRAINT "license_device_activations_license_key_id_fkey" FOREIGN KEY ("license_key_id") REFERENCES "license_keys"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "license_device_activations" ADD CONSTRAINT "license_device_activations_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
