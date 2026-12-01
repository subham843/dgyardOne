# D.G.YARD – Cosmetic Distribution Management ERP
## Architecture & Phase-by-Phase Implementation Plan

**Prepared for:** D.G.YARD (Digital Secure Smart Living)  
**Architecture Model:** TypeScript Monorepo (`npm workspaces`)

---

## 1. Selected Technology Stack & Deployment Topology

| Layer | Technology | Hosting / Runtime | Estimated Cost |
| :--- | :--- | :--- | :--- |
| **Web Admin Panel** | Next.js (App Router, TypeScript, Static Export `output: 'export'`), Tailwind CSS | **Firebase Hosting** (`*.web.app` free subdomain + SSL) | ₹0 / year |
| **Android Mobile App** | React Native (Expo SDK, TypeScript, `expo-sqlite`, `expo-camera`, `expo-image-manipulator`, `expo-location`) | Direct APK / Google Play | ₹0 (internal APK) |
| **Backend API & Cron** | NestJS (TypeScript), Prisma ORM, `@nestjs/schedule`, JWT + RBAC | **Linux VPS (Docker)** | ₹2,500–₹3,500 / year (with DB) |
| **Database** | Self-hosted **PostgreSQL 16** (with daily `pg_dump` backup to R2) | Same Linux VPS (Docker) | Included in VPS |
| **Object Storage** | **Cloudflare R2** (S3-compatible API) | Cloudflare R2 Free Tier (10 GB, 0 egress) | ₹0 / year |
| **Push Notifications** | Firebase Cloud Messaging (FCM) | Firebase Spark Plan | ₹0 / year |
| **Maps** | OpenStreetMap + Leaflet (Web) / OSM Tiles (Mobile) | OpenStreetMap | ₹0 / year |

---

## 2. Monorepo Directory Structure

```text
d:\Cosmetic ERP\
├── apps/
│   ├── api/                 # NestJS REST API, RBAC, Prisma ORM, Cron jobs, PDF/Excel
│   ├── web/                 # Next.js (Static Export for Firebase Hosting) Admin Panel
│   └── mobile/              # React Native Expo Android Application
├── packages/
│   └── shared/              # Shared TypeScript types, Role-Permission matrix, Zod schemas, Tax utils
├── docs/                    # Architecture, DB Schema docs, Deployment & Testing guides
├── docker-compose.yml       # Production/Local PostgreSQL + NestJS API containers
├── firebase.json            # Firebase Hosting config for apps/web/out
└── package.json             # npm workspaces root
```

---

## 3. Core Architectural & Business Rules

1. **Single Central PostgreSQL Database:** Every Web and Android transaction hits the NestJS API backed by one PostgreSQL database.
2. **Multi-Branch & Multi-Godown Ready:** Every inventory, order, purchase, invoice, and staff record carries `business_id`, `branch_id`, and (where applicable) `godown_id`. Initial seed sets up 1 business, 1 main branch, and 1 main godown.
3. **Strict Server-Side Authority:**
   - Prices, taxes (GST/Non-GST), discounts, credit limits, stock deductions (FEFO), and unique document sequences (`ORD-`, `INV-`, `RCP-`, `PO-`) are validated and committed inside PostgreSQL ACID transactions.
   - Zero database secrets or admin keys are ever shipped to Web or Mobile clients.
4. **Offline Idempotency (Mobile):** Mobile orders, payments, and attendance payloads carry a client-generated `client_request_id` (UUID) enforced via `UNIQUE` constraints on the server to guarantee zero duplicates on poor network retries.
5. **Attendance Photo Compression & 45-Day Auto-Purge:**
   - Mobile compresses check-in/check-out photos (`480px` max width, WebP/JPEG ~25–45 KB) before uploading to Cloudflare R2 (`attendance-photos/`).
   - **Two-layer purge:** Cloudflare R2 Lifecycle Rule (45 days) + NestJS nightly cron (`02:00 IST`) that deletes expired objects and updates `attendance_photos.is_purged = true`, `storage_key = NULL` while preserving `staff_attendance` timestamps, GPS coordinates, and payroll status indefinitely (skipping any record marked `hold_for_audit = true`).
6. **Accounting Integrity:** Posted invoices, bills, payments, and journal entries are immutable. Corrections use reversals, credit notes, or authorized audit-logged adjustments.

---

## 4. Development Phases (Module-by-Module)

- **Phase 1 – Foundation (Current):** Monorepo, `packages/shared` (6 roles & granular permissions, Zod DTOs), complete PostgreSQL schema + migration `0001_init`, NestJS Auth (JWT + refresh + sessions), RBAC Guards, Business/Branch/Godown/Staff CRUD, Audit Logs, Live-computed Dashboard summary endpoint, Next.js Firebase-ready Admin Shell (21 sidebar routes + Login + Staff/Settings + Dashboard), Expo starter shell.
- **Phase 2 – Masters & Purchase:** Suppliers, Companies, Brands, Categories, Units, Products, Prices, Purchase Orders, Goods Receipts (GRN), Purchase Bills, Purchase Returns, Supplier Payments & Ledger.
- **Phase 3 – Inventory (FEFO & Godown):** Batch inventory (`product_batches`), Stock Movements, Adjustments, Transfers, Low Stock & Expiry alerts, Stock Valuation.
- **Phase 4 – Dealer & Order Booking:** Dealer CRM, Phone/Market/Counter Order Booking, Daily Order Register (multi-filter), Approval workflow, Order-to-Invoice conversion.
- **Phase 5 – Sales & Collections:** GST/Non-GST Billing, PDF Invoice + WhatsApp share, Sales Returns & Credit Notes, Cash/UPI/Cheque collections, Cheque clearance/bounce, Multi-invoice allocation, Receipt numbering.
- **Phase 6 – Staff & Field Operations:** Photo + GPS Check-in/Check-out, Attendance Dashboard + Audit corrections, Working-hour GPS tracking + OSM Map, Field Visits & Follow-ups, Delivery Management.
- **Phase 7 – Mobile App (Expo Android):** Offline SQLite drafts & sync queue, Fast product/barcode search, Camera compression, Foreground location sharing, FCM push notifications.
- **Phase 8 – Accounting & Reporting:** Chart of Accounts, Auto-posted Journal Entries, Cash/Bank Books, Bank Reconciliation, Expenses, Trial Balance, P&L, Balance Sheet, PDF & Excel exports.
- **Phase 9 – Testing, Security & Production Launch:** RBAC/RLS security audit, backup/restore drill, UAT against Section 23 acceptance criteria, VPS + Firebase + R2 deployment.
