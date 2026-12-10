-- AlterTable
ALTER TABLE "notifications"
ADD COLUMN IF NOT EXISTS "image_url" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "notification_media" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "mime_type" TEXT NOT NULL,
    "data_bytes" BYTEA NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_media_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "notification_media_business_id_created_at_idx" ON "notification_media"("business_id", "created_at");

-- AddForeignKey
ALTER TABLE "notification_media" ADD CONSTRAINT "notification_media_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
