-- AlterTable businesses
ALTER TABLE "businesses"
ADD COLUMN IF NOT EXISTS "industry_type" TEXT NOT NULL DEFAULT 'GENERAL_TRADING',
ADD COLUMN IF NOT EXISTS "enable_variant_matrix" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "enable_serial_tracking" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "enable_multi_uom" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "enable_bom_production" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "upi_id" TEXT,
ADD COLUMN IF NOT EXISTS "upi_payee_name" TEXT,
ADD COLUMN IF NOT EXISTS "default_tds_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "default_tcs_percent" DECIMAL(5,2) NOT NULL DEFAULT 0;

-- Preserve batch/mfg/expiry experience for existing seeded business if previously enabled or medical/FMCG
-- (No destructive defaults; toggles stay non-breaking.)

-- AlterTable products
ALTER TABLE "products"
ADD COLUMN IF NOT EXISTS "secondary_unit_name" TEXT,
ADD COLUMN IF NOT EXISTS "unit_conversion_rate" DECIMAL(12,4) NOT NULL DEFAULT 1,
ADD COLUMN IF NOT EXISTS "variant_size" TEXT,
ADD COLUMN IF NOT EXISTS "variant_color" TEXT,
ADD COLUMN IF NOT EXISTS "variant_style" TEXT,
ADD COLUMN IF NOT EXISTS "warranty_months" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "salt_composition" TEXT;

-- AlterTable purchase_bill_items & sales_invoice_items & sales_invoices
ALTER TABLE "purchase_bill_items"
ADD COLUMN IF NOT EXISTS "serial_numbers" TEXT,
ADD COLUMN IF NOT EXISTS "variant_label" TEXT;

ALTER TABLE "sales_invoices"
ADD COLUMN IF NOT EXISTS "tds_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "tcs_amount" DECIMAL(14,2) NOT NULL DEFAULT 0;

ALTER TABLE "sales_invoice_items"
ADD COLUMN IF NOT EXISTS "serial_numbers" TEXT,
ADD COLUMN IF NOT EXISTS "variant_label" TEXT;

-- AlterTable expenses
ALTER TABLE "expenses"
ADD COLUMN IF NOT EXISTS "vendor_name" TEXT,
ADD COLUMN IF NOT EXISTS "bill_number" TEXT,
ADD COLUMN IF NOT EXISTS "tax_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "receipt_url" TEXT;

-- CreateTable quotations
CREATE TABLE IF NOT EXISTS "quotations" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "dealer_id" UUID NOT NULL,
    "quotation_number" TEXT NOT NULL,
    "quotation_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_until" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "terms_and_notes" TEXT,
    "converted_order_id" UUID,
    "converted_invoice_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "quotations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "quotations_business_id_quotation_number_key" ON "quotations"("business_id", "quotation_number");
CREATE INDEX IF NOT EXISTS "quotations_business_id_quotation_date_idx" ON "quotations"("business_id", "quotation_date");
DO $$ BEGIN ALTER TABLE "quotations" ADD CONSTRAINT "quotations_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "quotations" ADD CONSTRAINT "quotations_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "quotations" ADD CONSTRAINT "quotations_dealer_id_fkey" FOREIGN KEY ("dealer_id") REFERENCES "dealers"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "quotation_items" (
    "id" UUID NOT NULL,
    "quotation_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" DECIMAL(12,2) NOT NULL,
    "discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "tax_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "total_amount" DECIMAL(14,2) NOT NULL,
    "variant_label" TEXT,
    CONSTRAINT "quotation_items_pkey" PRIMARY KEY ("id")
);
DO $$ BEGIN ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- CreateTable delivery_challans
CREATE TABLE IF NOT EXISTS "delivery_challans" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "godown_id" UUID NOT NULL,
    "dealer_id" UUID NOT NULL,
    "challan_number" TEXT NOT NULL,
    "challan_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "challan_type" TEXT NOT NULL DEFAULT 'DISPATCH',
    "transporter_name" TEXT,
    "vehicle_number" TEXT,
    "lr_number" TEXT,
    "eway_bill_number" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DISPATCHED',
    "total_value" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "converted_invoice_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "delivery_challans_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "delivery_challans_business_id_challan_number_key" ON "delivery_challans"("business_id", "challan_number");
CREATE INDEX IF NOT EXISTS "delivery_challans_business_id_challan_date_idx" ON "delivery_challans"("business_id", "challan_date");
DO $$ BEGIN ALTER TABLE "delivery_challans" ADD CONSTRAINT "delivery_challans_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "delivery_challans" ADD CONSTRAINT "delivery_challans_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "delivery_challans" ADD CONSTRAINT "delivery_challans_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "godowns"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "delivery_challans" ADD CONSTRAINT "delivery_challans_dealer_id_fkey" FOREIGN KEY ("dealer_id") REFERENCES "dealers"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "delivery_challan_items" (
    "id" UUID NOT NULL,
    "challan_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" DECIMAL(12,2) NOT NULL,
    "total_amount" DECIMAL(14,2) NOT NULL,
    "batch_number" TEXT,
    "serial_numbers" TEXT,
    "variant_label" TEXT,
    CONSTRAINT "delivery_challan_items_pkey" PRIMARY KEY ("id")
);
DO $$ BEGIN ALTER TABLE "delivery_challan_items" ADD CONSTRAINT "delivery_challan_items_challan_id_fkey" FOREIGN KEY ("challan_id") REFERENCES "delivery_challans"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "delivery_challan_items" ADD CONSTRAINT "delivery_challan_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

-- CreateTable bom_recipes, bom_items, production_orders
CREATE TABLE IF NOT EXISTS "bom_recipes" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "finished_product_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "yield_quantity" INTEGER NOT NULL DEFAULT 1,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "bom_recipes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "bom_recipes_business_id_finished_product_id_name_key" ON "bom_recipes"("business_id", "finished_product_id", "name");
DO $$ BEGIN ALTER TABLE "bom_recipes" ADD CONSTRAINT "bom_recipes_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "bom_recipes" ADD CONSTRAINT "bom_recipes_finished_product_id_fkey" FOREIGN KEY ("finished_product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "bom_items" (
    "id" UUID NOT NULL,
    "bom_id" UUID NOT NULL,
    "raw_product_id" UUID NOT NULL,
    "quantity_required" DECIMAL(12,3) NOT NULL,
    CONSTRAINT "bom_items_pkey" PRIMARY KEY ("id")
);
DO $$ BEGIN ALTER TABLE "bom_items" ADD CONSTRAINT "bom_items_bom_id_fkey" FOREIGN KEY ("bom_id") REFERENCES "bom_recipes"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "bom_items" ADD CONSTRAINT "bom_items_raw_product_id_fkey" FOREIGN KEY ("raw_product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "production_orders" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "godown_id" UUID NOT NULL,
    "bom_id" UUID NOT NULL,
    "batch_count" INTEGER NOT NULL DEFAULT 1,
    "produced_qty" INTEGER NOT NULL,
    "batch_number" TEXT,
    "production_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "production_orders_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "production_orders_business_id_production_date_idx" ON "production_orders"("business_id", "production_date");
DO $$ BEGIN ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_godown_id_fkey" FOREIGN KEY ("godown_id") REFERENCES "godowns"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
DO $$ BEGIN ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_bom_id_fkey" FOREIGN KEY ("bom_id") REFERENCES "bom_recipes"("id") ON DELETE RESTRICT ON UPDATE CASCADE; EXCEPTION WHEN duplicate_object THEN null; END $$;
