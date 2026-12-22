import React from 'react';
import Link from 'next/link';
import { Lock, Mail, Phone, ShieldCheck, Trash2 } from 'lucide-react';
import { StorefrontFooter, StorefrontHeader } from '@/components/storefront-chrome';

export default function PrivacyPolicyPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#FBFBFD] text-[#1D1D1F]">
      <StorefrontHeader />

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-12 sm:px-6">
        <div className="rounded-[28px] border border-slate-200/80 bg-white p-7 shadow-[0_24px_60px_-24px_rgba(15,23,42,0.08)] sm:p-10">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3.5 py-1 text-[11px] font-semibold text-indigo-700">
            <ShieldCheck className="h-3.5 w-3.5" /> D.G.Yard One &bull; Official Privacy Policy
          </div>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-[#1D1D1F]">
            Privacy Policy &amp; Data Deletion
          </h1>
          <p className="mt-2 text-xs font-medium text-slate-500">
            Effective Date: December 22, 2026 &bull; Applies to D.G.Yard One Android App
            (<span className="font-mono">com.dgyard.erp</span>), Windows Desktop App, and Web Portal.
          </p>

          <div className="mt-8 space-y-7 text-sm leading-relaxed text-slate-700">
            <section>
              <h2 className="text-base font-bold text-[#1D1D1F]">1. Who We Are</h2>
              <p className="mt-2">
                D.G.Yard One is developed and operated by <strong>D.G.Yard Solutions</strong>{' '}
                (<a href="https://dgyard.com/dgyardone/" className="text-indigo-600 underline">dgyard.com/dgyardone</a>).
                We provide business billing, inventory, GST accounting, delivery management, and staff
                operations tools for verified businesses and their authorized employees.
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-[#1D1D1F]">2. Information We Collect</h2>
              <ul className="mt-2 list-disc space-y-2 pl-5">
                <li>
                  <strong>Account &amp; Business Profile Data:</strong> Full name, mobile number, email
                  address, company name, GSTIN, branch details, and business transaction records
                  (invoices, quotations, ledgers, purchases, and customer/supplier records) entered by
                  your business.
                </li>
                <li>
                  <strong>Camera &amp; Photos:</strong> Used solely when an employee taps to capture an
                  in-app attendance Check-In / Check-Out selfie or scans a product barcode / supplier bill.
                  Attendance selfies are compressed locally on the device and retained up to 45 days for
                  employer attendance verification.
                </li>
                <li>
                  <strong>Location Data (Precise &amp; Approximate GPS):</strong> Collected when an
                  authorized employee performs Selfie + GPS Check-In / Check-Out, records a dealer field
                  visit, or keeps active duty shift location sharing enabled between Check-In and Check-Out.
                  Location tracking automatically stops on Check-Out or Sign-Out.
                </li>
                <li>
                  <strong>Device &amp; Notification Identifiers:</strong> Firebase Cloud Messaging (FCM) /
                  Expo push notification tokens and basic OS/device identifiers are collected to deliver
                  shift reminders, billing/order alerts, and enforce single-device license security.
                </li>
              </ul>
            </section>

            <section>
              <h2 className="text-base font-bold text-[#1D1D1F]">3. How We Use Your Data</h2>
              <p className="mt-2">
                Your data is used strictly to operate your company&apos;s ERP workspace, synchronize offline
                records across authorized devices, verify staff attendance and field visits, and send
                operational alerts. <strong>We do not show third-party ads, and we never sell or rent
                business or employee data to third parties.</strong>
              </p>
            </section>

            <section>
              <h2 className="text-base font-bold text-[#1D1D1F]">
                4. Data Encryption, Tenant Isolation &amp; Storage
              </h2>
              <div className="mt-2 flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <div>
                  Every company&apos;s cloud records are strictly isolated per tenant ID, and all network
                  communication between the Android app, Desktop app, Web portal, and API servers is
                  encrypted over HTTPS/TLS. Offline backups exported from Windows Desktop use AES-256-GCM
                  encryption.
                </div>
              </div>
            </section>

            <section
              id="delete-account"
              className="rounded-2xl border border-rose-200/80 bg-rose-50/50 p-5"
            >
              <div className="flex items-center gap-2 text-base font-bold text-[#1D1D1F]">
                <Trash2 className="h-4 w-4 text-rose-600" />
                <h2>5. Account &amp; Data Deletion Request</h2>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-700">
                Users and company administrators can request permanent deletion of their user account,
                attendance selfies, GPS location logs, push tokens, and workspace data at any time:
              </p>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs text-slate-700">
                <li>
                  <strong>Self / Employer Removal:</strong> Company Owners/Admins can deactivate or remove
                  staff members directly inside the D.G.Yard One Staff settings.
                </li>
                <li>
                  <strong>Direct Deletion Request:</strong> Email{' '}
                  <a href="mailto:support@dgyard.com" className="font-semibold text-indigo-700 underline">
                    support@dgyard.com
                  </a>{' '}
                  (or{' '}
                  <a href="mailto:info@dgyard.com" className="font-semibold text-indigo-700 underline">
                    info@dgyard.com
                  </a>
                  ) from your registered email or call/WhatsApp{' '}
                  <a href="tel:+918298955009" className="font-semibold text-indigo-700 underline">
                    +91 8298955009
                  </a>{' '}
                  with your registered mobile number and company name. Verified deletion requests are
                  completed within 7 business days.
                </li>
              </ul>
            </section>

            <section>
              <h2 className="text-base font-bold text-[#1D1D1F]">6. Contact Us</h2>
              <div className="mt-2 flex flex-wrap gap-4 text-xs font-medium text-slate-600">
                <a href="mailto:info@dgyard.com" className="inline-flex items-center gap-1.5 hover:text-[#1D1D1F]">
                  <Mail className="h-3.5 w-3.5 text-indigo-600" /> info@dgyard.com
                </a>
                <a href="tel:+918298955009" className="inline-flex items-center gap-1.5 hover:text-[#1D1D1F]">
                  <Phone className="h-3.5 w-3.5 text-indigo-600" /> +91 8298955009
                </a>
                <Link href="/" className="text-indigo-600 hover:underline">
                  Back to D.G.Yard One Home
                </Link>
              </div>
            </section>
          </div>
        </div>
      </main>

      <StorefrontFooter />
    </div>
  );
}
