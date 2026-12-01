# Database Schema Documentation (`PostgreSQL 16 + Prisma`)

## Design Principles
1. **Multi-Branch & Multi-Godown Ready:** Every core transactional and master table scopes by `business_id` and (where applicable) `branch_id` and `godown_id`.
2. **Idempotency for Mobile Offline Sync:** `sales_orders`, `payments`, and `sync_events` enforce unique `(business_id, client_request_id)` constraints.
3. **Attendance 45-Day Photo Retention:**
   - `staff_attendance` stores permanent check-in/check-out timestamps, GPS coordinates, accuracy, and status.
   - `attendance_photos` stores compressed image metadata (`storage_key`, `file_size_bytes`, `expires_at = captured_at + 45 days`, `hold_for_audit`, `is_purged`, `purged_at`).
   - Nightly retention job + Cloudflare R2 lifecycle rule delete expired image objects while leaving `staff_attendance` intact.
4. **Immutable Financial Trail:** Posted invoices, bills, payments, and journal entries are never hard-deleted; corrections use reversals, credit notes, or audit-logged adjustments.

## Schema Change Log
- `0001_init`: Initial full relational schema covering Business/RBAC, Purchase, FEFO Batch Inventory, Dealers, Sales Orders/Invoices, Collections, Staff Attendance & Tracking, Accounting, and System tables.
- `0002_batch_expiry_toggles`: Added `enable_batch_number`, `enable_mfg_date`, and `enable_expiry_date` toggles on `businesses` so batch/manufacturing/expiry tracking can be enabled or disabled from Business Settings.
