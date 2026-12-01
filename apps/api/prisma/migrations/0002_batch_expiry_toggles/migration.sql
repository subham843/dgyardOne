-- AlterTable
ALTER TABLE "businesses"
ADD COLUMN "enable_batch_number" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "enable_mfg_date" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "enable_expiry_date" BOOLEAN NOT NULL DEFAULT false;
