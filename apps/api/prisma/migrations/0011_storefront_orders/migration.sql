CREATE TABLE IF NOT EXISTS "storefront_orders" (
  "id" UUID NOT NULL,
  "reference" TEXT NOT NULL,
  "customer_name" TEXT NOT NULL,
  "customer_email" TEXT NOT NULL,
  "customer_mobile" TEXT NOT NULL,
  "company_name" TEXT NOT NULL,
  "plan_tier" "LicensePlanTier" NOT NULL,
  "billing_cycle" "LicenseBillingCycle" NOT NULL,
  "amount" INTEGER NOT NULL,
  "payment_method" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'REQUESTED',
  "razorpay_order_id" TEXT,
  "razorpay_payment_id" TEXT,
  "license_key_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "storefront_orders_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "storefront_orders_reference_key"
  ON "storefront_orders"("reference");
CREATE UNIQUE INDEX IF NOT EXISTS "storefront_orders_razorpay_order_id_key"
  ON "storefront_orders"("razorpay_order_id");
CREATE INDEX IF NOT EXISTS "storefront_orders_status_created_at_idx"
  ON "storefront_orders"("status", "created_at");
