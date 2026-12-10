# D.G.YARD ERP – Setup, Migrations & Deployment Guide

## 1. Local Development Setup

1. Copy `.env.example` to `.env` and fill in strong secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `SEED_OWNER_PASSWORD`).
2. Start PostgreSQL 16 (via Docker `docker compose up -d postgres` or local PostgreSQL).
3. Install dependencies from the repository root:
   ```bash
   npm install
   ```
4. Build shared workspace & generate Prisma Client:
   ```bash
   npm run build:shared
   npm --workspace=@dgyard/api run prisma:generate
   ```
5. Run database migrations & initial seed:
   ```bash
   npm --workspace=@dgyard/api run prisma:migrate
   npm --workspace=@dgyard/api run prisma:seed
   ```
6. Start API & Web Panel:
   ```bash
   npm run dev:api
   npm run dev:web
   ```

## 2. Firebase Hosting Deployment (Web Admin Panel – ₹0/year)

1. Build static export (`apps/web/out`):
   ```bash
   NEXT_PUBLIC_API_URL=https://your-api-domain/api/v1 npm run build:web
   ```
2. Deploy to Firebase Hosting (`*.web.app` free domain + SSL):
   ```bash
   npx firebase-tools login
   npx firebase-tools deploy --only hosting
   ```

The public storefront reads its plans and offers from the Super Admin **Website Pricing & Offers**
settings. Configure the API host's `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` environment values
to enable online checkout. UPI and manual transfer instructions can be maintained in the same
Super Admin settings panel; without Razorpay credentials, WhatsApp and manual payment remain
available.

## 3. VPS Deployment (PostgreSQL + NestJS API)

1. Provision a small Linux VPS (2 vCPU / 2–4 GB RAM) with Docker & Docker Compose.
2. Copy `.env` to the server and start services:
   ```bash
   docker compose up -d --build
   docker compose exec api npm --workspace=@dgyard/api run prisma:migrate
   ```
3. Configure Cloudflare R2 Object Lifecycle Rule on prefix `attendance-photos/` to expire objects after **45 days** (backing up the NestJS nightly retention cron at `02:00 AM IST`).
4. Schedule daily `pg_dump` backups to a private Cloudflare R2 bucket via `cron`.
