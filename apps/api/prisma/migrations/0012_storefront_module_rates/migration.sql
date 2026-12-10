CREATE TABLE IF NOT EXISTS "storefront_module_rates" (
  "module_key" TEXT NOT NULL,
  "monthly_price" INTEGER NOT NULL DEFAULT 0,
  "yearly_price" INTEGER NOT NULL DEFAULT 0,
  "perpetual_price" INTEGER NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "storefront_module_rates_pkey" PRIMARY KEY ("module_key")
);
