-- Tally / Zoho / Khata Book Feature Suite Migration (idempotent)

ALTER TABLE "businesses"
  ADD COLUMN IF NOT EXISTS "gst_scheme" TEXT NOT NULL DEFAULT 'REGULAR',
  ADD COLUMN IF NOT EXISTS "composition_rate_percent" DECIMAL(5,2) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "credit_limit_mode" TEXT NOT NULL DEFAULT 'WARN',
  ADD COLUMN IF NOT EXISTS "default_due_days" INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS "overdue_interest_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "auto_remind_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "einvoice_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "gst_portal_gsp_provider" TEXT,
  ADD COLUMN IF NOT EXISTS "gst_portal_username" TEXT,
  ADD COLUMN IF NOT EXISTS "base_currency" TEXT NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS "loyalty_points_per_100" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "loyalty_redeem_value" DECIMAL(8,2) NOT NULL DEFAULT 1;

ALTER TABLE "dealers"
  ADD COLUMN IF NOT EXISTS "portal_token" TEXT,
  ADD COLUMN IF NOT EXISTS "loyalty_points" INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS "dealers_portal_token_key" ON "dealers"("portal_token");

CREATE TABLE IF NOT EXISTS "cost_centres" (
  "id" UUID NOT NULL,
  "business_id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cost_centres_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "cost_centres_business_id_code_key" ON "cost_centres"("business_id", "code");

DO $$ BEGIN
  ALTER TABLE "cost_centres" ADD CONSTRAINT "cost_centres_business_id_fkey"
    FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "sales_invoices"
  ADD COLUMN IF NOT EXISTS "due_date" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "currency_code" TEXT NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS "exchange_rate" DECIMAL(12,4) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "foreign_total_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "coupon_code" TEXT,
  ADD COLUMN IF NOT EXISTS "coupon_discount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "loyalty_points_redeemed" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "loyalty_discount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "loyalty_points_earned" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "is_reverse_charge" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "rcm_tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "irn" TEXT,
  ADD COLUMN IF NOT EXISTS "ack_number" TEXT,
  ADD COLUMN IF NOT EXISTS "ack_date" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "signed_qr_code" TEXT,
  ADD COLUMN IF NOT EXISTS "eway_bill_number" TEXT,
  ADD COLUMN IF NOT EXISTS "eway_bill_date" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cost_centre_id" UUID;

DO $$ BEGIN
  ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_cost_centre_id_fkey"
    FOREIGN KEY ("cost_centre_id") REFERENCES "cost_centres"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "purchase_bills"
  ADD COLUMN IF NOT EXISTS "due_date" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "is_reverse_charge" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "rcm_tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "currency_code" TEXT NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS "exchange_rate" DECIMAL(12,4) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "cost_centre_id" UUID;

DO $$ BEGIN
  ALTER TABLE "purchase_bills" ADD CONSTRAINT "purchase_bills_cost_centre_id_fkey"
    FOREIGN KEY ("cost_centre_id") REFERENCES "cost_centres"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "expenses"
  ADD COLUMN IF NOT EXISTS "cost_centre_id" UUID;

DO $$ BEGIN
  ALTER TABLE "expenses" ADD CONSTRAINT "expenses_cost_centre_id_fkey"
    FOREIGN KEY ("cost_centre_id") REFERENCES "cost_centres"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "journal_entries"
  ADD COLUMN IF NOT EXISTS "cost_centre_id" UUID;

DO $$ BEGIN
  ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_cost_centre_id_fkey"
    FOREIGN KEY ("cost_centre_id") REFERENCES "cost_centres"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "quotations"
  ADD COLUMN IF NOT EXISTS "currency_code" TEXT NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS "exchange_rate" DECIMAL(12,4) NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS "khata_entries" (
  "id" UUID NOT NULL,
  "business_id" UUID NOT NULL,
  "party_type" TEXT NOT NULL DEFAULT 'DEALER',
  "dealer_id" UUID,
  "supplier_id" UUID,
  "entry_type" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "entry_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "payment_mode" "PaymentMode" NOT NULL DEFAULT 'CASH',
  "note" TEXT,
  "journal_entry_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "khata_entries_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "khata_entries_business_id_entry_date_idx" ON "khata_entries"("business_id", "entry_date");
CREATE INDEX IF NOT EXISTS "khata_entries_business_id_dealer_id_idx" ON "khata_entries"("business_id", "dealer_id");
CREATE INDEX IF NOT EXISTS "khata_entries_business_id_supplier_id_idx" ON "khata_entries"("business_id", "supplier_id");

DO $$ BEGIN
  ALTER TABLE "khata_entries" ADD CONSTRAINT "khata_entries_business_id_fkey"
    FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "khata_entries" ADD CONSTRAINT "khata_entries_dealer_id_fkey"
    FOREIGN KEY ("dealer_id") REFERENCES "dealers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "khata_entries" ADD CONSTRAINT "khata_entries_supplier_id_fkey"
    FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "payment_reminder_logs" (
  "id" UUID NOT NULL,
  "business_id" UUID NOT NULL,
  "dealer_id" UUID NOT NULL,
  "channel" TEXT NOT NULL DEFAULT 'WHATSAPP',
  "overdue_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "message" TEXT NOT NULL,
  "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_reminder_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "payment_reminder_logs_business_id_sent_at_idx" ON "payment_reminder_logs"("business_id", "sent_at");

DO $$ BEGIN
  ALTER TABLE "payment_reminder_logs" ADD CONSTRAINT "payment_reminder_logs_business_id_fkey"
    FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "payment_reminder_logs" ADD CONSTRAINT "payment_reminder_logs_dealer_id_fkey"
    FOREIGN KEY ("dealer_id") REFERENCES "dealers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "recurring_invoices" (
  "id" UUID NOT NULL,
  "business_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "godown_id" UUID NOT NULL,
  "dealer_id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "frequency" TEXT NOT NULL DEFAULT 'MONTHLY',
  "next_run_date" TIMESTAMP(3) NOT NULL,
  "last_run_at" TIMESTAMP(3),
  "total_runs" INTEGER NOT NULL DEFAULT 0,
  "is_gst_invoice" BOOLEAN NOT NULL DEFAULT true,
  "currency_code" TEXT NOT NULL DEFAULT 'INR',
  "exchange_rate" DECIMAL(12,4) NOT NULL DEFAULT 1,
  "items_json" JSONB NOT NULL,
  "auto_remind" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "recurring_invoices_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "recurring_invoices_business_id_next_run_date_is_active_idx"
  ON "recurring_invoices"("business_id", "next_run_date", "is_active");

DO $$ BEGIN
  ALTER TABLE "recurring_invoices" ADD CONSTRAINT "recurring_invoices_business_id_fkey"
    FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "recurring_invoices" ADD CONSTRAINT "recurring_invoices_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "recurring_invoices" ADD CONSTRAINT "recurring_invoices_godown_id_fkey"
    FOREIGN KEY ("godown_id") REFERENCES "godowns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "recurring_invoices" ADD CONSTRAINT "recurring_invoices_dealer_id_fkey"
    FOREIGN KEY ("dealer_id") REFERENCES "dealers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "coupon_codes" (
  "id" UUID NOT NULL,
  "business_id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "discount_type" TEXT NOT NULL DEFAULT 'PERCENT',
  "discount_value" DECIMAL(10,2) NOT NULL,
  "min_bill_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "max_discount_amount" DECIMAL(14,2),
  "expires_at" TIMESTAMP(3),
  "usage_count" INTEGER NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "coupon_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "coupon_codes_business_id_code_key" ON "coupon_codes"("business_id", "code");

DO $$ BEGIN
  ALTER TABLE "coupon_codes" ADD CONSTRAINT "coupon_codes_business_id_fkey"
    FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "loyalty_transactions" (
  "id" UUID NOT NULL,
  "business_id" UUID NOT NULL,
  "dealer_id" UUID NOT NULL,
  "sales_invoice_id" UUID,
  "points_delta" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loyalty_transactions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "loyalty_transactions_business_id_dealer_id_idx"
  ON "loyalty_transactions"("business_id", "dealer_id");

DO $$ BEGIN
  ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_business_id_fkey"
    FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_dealer_id_fkey"
    FOREIGN KEY ("dealer_id") REFERENCES "dealers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
