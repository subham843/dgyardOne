CREATE TABLE IF NOT EXISTS "storefront_plans" (
  "id" UUID NOT NULL,
  "plan_tier" "LicensePlanTier" NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "monthly_price" INTEGER NOT NULL DEFAULT 0,
  "yearly_price" INTEGER NOT NULL DEFAULT 0,
  "perpetual_price" INTEGER NOT NULL DEFAULT 0,
  "monthly_offer_price" INTEGER,
  "yearly_offer_price" INTEGER,
  "perpetual_offer_price" INTEGER,
  "offer_label" TEXT,
  "features" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "max_users" INTEGER NOT NULL DEFAULT 5,
  "max_devices" INTEGER NOT NULL DEFAULT 1,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "storefront_plans_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "storefront_plans_plan_tier_key"
  ON "storefront_plans"("plan_tier");

INSERT INTO "storefront_plans"
  ("id", "plan_tier", "title", "description", "features", "max_users", "max_devices")
VALUES
  (gen_random_uuid(), 'OFFLINE', 'Offline', 'Run your business from your own device.', ARRAY['Desktop billing and inventory', 'Local data storage', 'License support'], 5, 1),
  (gen_random_uuid(), 'CLOUD', 'Cloud', 'Your business, securely connected from anywhere.', ARRAY['Cloud sync and backups', 'Web access from anywhere', 'Sales, inventory and accounts'], 15, 5),
  (gen_random_uuid(), 'HYBRID', 'Hybrid', 'The flexibility of cloud with offline continuity.', ARRAY['Cloud and offline workflows', 'Cross-device sync', 'Priority support'], 15, 5)
ON CONFLICT ("plan_tier") DO NOTHING;

CREATE TABLE IF NOT EXISTS "storefront_config" (
  "id" TEXT NOT NULL DEFAULT 'main',
  "support_phone" TEXT NOT NULL DEFAULT '8298955009',
  "support_email" TEXT NOT NULL DEFAULT 'info@dgyard.com',
  "whatsapp_phone" TEXT NOT NULL DEFAULT '8298955009',
  "upi_id" TEXT,
  "manual_payment_instructions" TEXT,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "storefront_config_pkey" PRIMARY KEY ("id")
);

INSERT INTO "storefront_config" ("id") VALUES ('main')
ON CONFLICT ("id") DO NOTHING;
