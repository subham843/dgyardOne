-- Commercial SaaS entitlements, module selection, GST invoices, coupons & cleaner unbound licenses
ALTER TABLE "businesses"
  ADD COLUMN IF NOT EXISTS "enabled_modules" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "license_keys"
  ALTER COLUMN "business_id" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "customer_name" TEXT,
  ADD COLUMN IF NOT EXISTS "customer_mobile" TEXT,
  ADD COLUMN IF NOT EXISTS "customer_company_name" TEXT,
  ADD COLUMN IF NOT EXISTS "enabled_modules" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE INDEX IF NOT EXISTS "license_keys_bound_email_status_idx"
  ON "license_keys"("bound_email", "status");

ALTER TABLE "storefront_config"
  ADD COLUMN IF NOT EXISTS "vendor_legal_name" TEXT,
  ADD COLUMN IF NOT EXISTS "vendor_gstin" TEXT,
  ADD COLUMN IF NOT EXISTS "vendor_address" TEXT,
  ADD COLUMN IF NOT EXISTS "gst_percent" INTEGER NOT NULL DEFAULT 18,
  ADD COLUMN IF NOT EXISTS "windows_download_url" TEXT,
  ADD COLUMN IF NOT EXISTS "android_download_url" TEXT;

ALTER TABLE "storefront_orders"
  ADD COLUMN IF NOT EXISTS "customer_gstin" TEXT,
  ADD COLUMN IF NOT EXISTS "selected_modules" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "base_amount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "discount_amount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "gst_amount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "coupon_code" TEXT,
  ADD COLUMN IF NOT EXISTS "utr_number" TEXT,
  ADD COLUMN IF NOT EXISTS "payment_notes" TEXT,
  ADD COLUMN IF NOT EXISTS "invoice_number" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "storefront_orders_invoice_number_key"
  ON "storefront_orders"("invoice_number");
CREATE INDEX IF NOT EXISTS "storefront_orders_customer_email_idx"
  ON "storefront_orders"("customer_email");

CREATE TABLE IF NOT EXISTS "storefront_coupons" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "discount_percent" INTEGER NOT NULL,
  "max_discount_amount" INTEGER,
  "expires_at" TIMESTAMP(3),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "usage_count" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "storefront_coupons_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "storefront_coupons_code_key"
  ON "storefront_coupons"("code");
