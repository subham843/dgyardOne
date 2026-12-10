-- CreateTable cloud_backup_snapshots
CREATE TABLE IF NOT EXISTS "cloud_backup_snapshots" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "note" TEXT,
    "size_bytes" INTEGER NOT NULL,
    "record_summary" JSONB NOT NULL,
    "compressed_payload" BYTEA NOT NULL,
    "created_by_member_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cloud_backup_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "cloud_backup_snapshots_business_id_created_at_idx" ON "cloud_backup_snapshots"("business_id", "created_at");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "cloud_backup_snapshots" ADD CONSTRAINT "cloud_backup_snapshots_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
