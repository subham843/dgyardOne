'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Download, Mail, MessageCircle, Printer, Settings2, Share2 } from 'lucide-react';
import { PrintSignatoryBlock } from '@/components/print-signatory-block';
import { UsbDscSignButton } from '@/components/usb-dsc-sign-button';
import { downloadVoucherPdf, emailVoucherPdf, whatsappVoucherPdf } from '@/lib/email-share';
import type { DesktopDscCertificate } from '@/types/desktop';
import {
  INVOICE_PAGE_SIZE_OPTIONS,
  PRINT_FORMAT_OPTIONS,
  amountToIndianWords,
  parseStoredPageSize,
  resolvePageCssDimensions,
  triggerCleanPrint,
  type InvoiceBusinessProfile,
  type InvoiceMarginPreset,
  type InvoiceOrientation,
  type InvoicePagePreset,
  type InvoicePageSetup,
  type PrintFormatTemplate,
} from '@/lib/invoice-print';

export interface PrintableVoucherItem {
  id: string;
  name: string;
  sublabel?: string | null;
  hsnCode?: string | null;
  quantity: number;
  freeQuantity?: number;
  unitPrice: number;
  discountPercent?: number;
  taxPercent?: number;
  totalAmount: number;
}

export interface PrintableVoucherData {
  docCategory: 'QUOTATION' | 'CHALLAN' | 'SALES_RETURN' | 'PURCHASE_RETURN';
  docHeading: string;
  docNumber: string;
  docDate: string;
  extraMeta?: Array<{ label: string; value: string }>;
  partyLabel: string;
  partyName: string;
  partyEmail?: string | null;
  partyPhone?: string | null;
  partySublabel?: string | null;
  partyGstin?: string | null;
  partyAddress?: string | null;
  items: PrintableVoucherItem[];
  subtotal?: number;
  discountAmount?: number;
  taxAmount?: number;
  totalAmount: number;
  notesLabel?: string;
  notesText?: string | null;
  showReceiverSignature?: boolean;
  hidePriceInChallan?: boolean;
}

const LOCAL_VOUCHER_SETUP_KEY = 'dgyard_voucher_page_setup_v1';

export function VoucherPrintView({
  voucher,
  business,
  initialSetup,
  disableStorageSync = false,
  onClose,
}: {
  voucher: PrintableVoucherData;
  business: InvoiceBusinessProfile;
  initialSetup?: Partial<InvoicePageSetup>;
  disableStorageSync?: boolean;
  onClose: () => void;
}) {
  const defaultSize = useMemo(
    () => parseStoredPageSize(business.invoicePageSize),
    [business.invoicePageSize],
  );

  const [setup, setSetup] = useState<InvoicePageSetup>(() => {
    const base: InvoicePageSetup = {
      preset: defaultSize.preset,
      customWidthMm: defaultSize.customWidthMm,
      customHeightMm: defaultSize.customHeightMm,
      orientation: 'portrait',
      margin: 'normal',
      template: business.defaultPrintFormat || 'CLASSIC',
      showLogo: true,
      showHsn: false,
      showFreeQty: true,
      showGstSplit: false,
      showTerms: true,
      showSignature: true,
      showDigitalSignature: false,
      showStamp: true,
      copyLabel: '',
    };
    if (!disableStorageSync && typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(LOCAL_VOUCHER_SETUP_KEY);
        if (saved) {
          return {
            ...base,
            ...(JSON.parse(saved) as Partial<InvoicePageSetup>),
            ...(initialSetup ?? {}),
            showDigitalSignature: false,
          };
        }
      } catch {
        // ignore invalid stored setup
      }
    }
    return {
      ...base,
      ...(initialSetup ?? {}),
      showDigitalSignature: false,
    };
  });

  const [showSetupBar, setShowSetupBar] = useState(true);
  const [activeDscCert, setActiveDscCert] = useState<DesktopDscCertificate | null>(null);

  useEffect(() => {
    if (disableStorageSync || typeof window === 'undefined') return;
    try {
      localStorage.setItem(LOCAL_VOUCHER_SETUP_KEY, JSON.stringify(setup));
    } catch {
      // ignore
    }
  }, [setup, disableStorageSync]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    let savedTitle: string | null = null;
    const onBeforePrint = () => {
      savedTitle = document.title;
      document.title = '\u00A0';
    };
    const onAfterPrint = () => {
      if (savedTitle !== null) {
        document.title = savedTitle;
        savedTitle = null;
      }
    };
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
    };
  }, []);

  const pageCss = useMemo(() => resolvePageCssDimensions(setup), [setup]);
  const sellerDisplay = business.name?.trim() || 'Authorized Company';
  const sellerAddress = [business.address, business.city, business.state, business.pinCode]
    .filter(Boolean)
    .join(', ');
  const isCompactMode = pageCss.isThermal || setup.template === 'COMPACT';
  const isModernMode = !isCompactMode && setup.template === 'MODERN';
  const docDateFormatted = new Date(voucher.docDate).toLocaleDateString('en-IN');
  const showHsnCol = voucher.items.some((it) => Boolean(it.hsnCode));

  return (
    <div className="space-y-4 print:space-y-0">
      <style>{`
        @page {
          size: ${pageCss.cssSize};
          margin: ${pageCss.marginCss};
          @top-left { content: none; }
          @top-center { content: none; }
          @top-right { content: none; }
          @bottom-left { content: none; }
          @bottom-center { content: none; }
          @bottom-right { content: none; }
        }
        @media print {
          html,
          body {
            margin: 0 !important;
            padding: 0 !important;
            height: auto !important;
            min-height: 0 !important;
            background: #ffffff !important;
            background-image: none !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .dgyard-print-page-wrap {
            padding: 0 !important;
            margin: 0 !important;
            overflow: visible !important;
          }
          .dgyard-voucher-sheet {
            width: 100% !important;
            max-width: 100% !important;
            box-shadow: none !important;
            margin: 0 !important;
            padding: ${isCompactMode ? '6px' : '12px'} !important;
          }
          .dgyard-voucher-sheet tr,
          .dgyard-print-block {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .dgyard-voucher-sheet table {
            width: 100% !important;
            table-layout: fixed !important;
            break-inside: auto !important;
            page-break-inside: auto !important;
          }
          .dgyard-voucher-sheet thead {
            display: table-header-group !important;
          }
          .dgyard-voucher-sheet tbody {
            break-inside: auto !important;
          }
          .dgyard-voucher-sheet tbody tr {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .dgyard-voucher-sheet th,
          .dgyard-voucher-sheet td {
            overflow-wrap: anywhere !important;
            word-break: normal !important;
          }
        }
      `}</style>

      {/* Toolbar (Hidden in print) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm print:hidden space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Back to List
            </button>
            <button
              type="button"
              onClick={() => setShowSetupBar((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                showSetupBar
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              Format &amp; Signatory Setup
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void whatsappVoucherPdf(voucher, voucher.partyPhone, business, setup)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              WhatsApp PDF
            </button>
            <button
              type="button"
              onClick={() => void emailVoucherPdf(voucher, business, setup)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              <Mail className="h-3.5 w-3.5" />
              Email PDF
            </button>
            <button
              type="button"
              onClick={() => void downloadVoucherPdf(voucher, business, setup)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </button>
            <button
              type="button"
              onClick={() => void whatsappVoucherPdf(voucher, voucher.partyPhone, business, setup)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share PDF
            </button>
            <UsbDscSignButton
              defaultFilename={`${voucher.docNumber}-Signed`}
              reason={voucher.docHeading}
              location={business.city || business.state || 'India'}
              preset={setup.preset}
              customWidthMm={setup.customWidthMm}
              customHeightMm={setup.customHeightMm}
              landscape={setup.orientation === 'landscape'}
              onBeforeDscSign={setActiveDscCert}
              onAfterDscSign={() => setActiveDscCert(null)}
            />
            <button
              type="button"
              onClick={() => triggerCleanPrint('')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:from-indigo-700 hover:to-violet-700"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save PDF
            </button>
          </div>
        </div>

        {showSetupBar && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Print Format (3 Styles)</label>
                <select
                  value={setup.template}
                  onChange={(e) =>
                    setSetup((s) => ({ ...s, template: e.target.value as PrintFormatTemplate }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium"
                >
                  {PRINT_FORMAT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Page Size</label>
                <select
                  value={setup.preset}
                  onChange={(e) =>
                    setSetup((s) => ({ ...s, preset: e.target.value as InvoicePagePreset }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  {INVOICE_PAGE_SIZE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label} ({opt.dimensions})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Orientation</label>
                <select
                  disabled={setup.preset === 'THERMAL_80' || setup.preset === 'THERMAL_58'}
                  value={setup.orientation}
                  onChange={(e) =>
                    setSetup((s) => ({ ...s, orientation: e.target.value as InvoiceOrientation }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 disabled:opacity-50"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Margins</label>
                <select
                  value={setup.margin}
                  onChange={(e) =>
                    setSetup((s) => ({ ...s, margin: e.target.value as InvoiceMarginPreset }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="compact">Compact (6mm)</option>
                  <option value="normal">Normal (12mm)</option>
                  <option value="wide">Wide (18mm)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-200 pt-2.5">
              <label className="flex items-center gap-1.5 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={setup.showLogo}
                  onChange={(e) => setSetup((s) => ({ ...s, showLogo: e.target.checked }))}
                />
                <span>Company Logo</span>
              </label>
              <label className="flex items-center gap-1.5 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={setup.showSignature}
                  onChange={(e) => setSetup((s) => ({ ...s, showSignature: e.target.checked }))}
                />
                <span>Signature</span>
              </label>
              <label className="flex items-center gap-1.5 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={setup.showStamp}
                  onChange={(e) => setSetup((s) => ({ ...s, showStamp: e.target.checked }))}
                />
                <span>Company Stamp / Seal</span>
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Printable Document Sheet */}
      <div className="dgyard-print-page-wrap overflow-x-auto px-2 py-3 print:overflow-visible print:p-0">
        {isCompactMode ? (
          /* FORMAT 3: COMPACT / THERMAL RECEIPT */
          <div
            style={{ width: pageCss.isThermal ? pageCss.previewWidthCss : '440px', maxWidth: '100%' }}
            className="dgyard-voucher-sheet mx-auto rounded-lg border border-slate-300 bg-white p-4 font-mono text-[11px] leading-tight text-slate-900 shadow-sm"
          >
            <div className="border-b border-dashed border-slate-400 pb-2 text-center">
              {setup.showLogo && business.logoDataUrl && (
                <img
                  src={business.logoDataUrl}
                  alt={sellerDisplay}
                  className="mx-auto mb-1.5 max-h-12 max-w-[140px] object-contain"
                />
              )}
              <div className="text-sm font-bold uppercase">{sellerDisplay}</div>
              {sellerAddress && <div className="mt-0.5 text-[10px]">{sellerAddress}</div>}
              {business.phone && <div className="text-[10px]">Ph: {business.phone}</div>}
              {business.gstin && <div className="text-[10px] font-bold">GSTIN: {business.gstin}</div>}
              <div className="mt-1.5 inline-block border border-slate-700 px-2 py-0.5 text-[10px] font-bold uppercase">
                {voucher.docHeading}
              </div>
            </div>

            <div className="space-y-0.5 border-b border-dashed border-slate-400 py-2 text-[10px]">
              <div className="flex justify-between">
                <span>No: {voucher.docNumber}</span>
                <span>{docDateFormatted}</span>
              </div>
              <div className="font-bold">
                {voucher.partyLabel}: {voucher.partyName}
              </div>
              {voucher.partySublabel && <div>{voucher.partySublabel}</div>}
              {voucher.partyGstin && <div>GSTIN: {voucher.partyGstin}</div>}
              {voucher.extraMeta?.map((m) => (
                <div key={m.label}>
                  {m.label}: {m.value}
                </div>
              ))}
            </div>

            <div className="border-b border-dashed border-slate-400 py-2">
              <div className="mb-1 flex justify-between border-b border-slate-300 pb-0.5 text-[10px] font-bold">
                <span>ITEM</span>
                <span>{voucher.hidePriceInChallan ? 'QTY' : 'AMT'}</span>
              </div>
              <div className="space-y-1.5">
                {voucher.items.map((it, i) => (
                  <div key={it.id} className="text-[10px]">
                    <div className="font-semibold break-words [overflow-wrap:anywhere]">
                      {i + 1}. {it.name}
                    </div>
                    {it.sublabel && (
                      <div className="text-[9px] text-slate-500 break-words [overflow-wrap:anywhere]">
                        {it.sublabel.replace(/,\s*/g, ', ')}
                      </div>
                    )}
                    <div className="flex justify-between text-slate-700">
                      <span>
                        Qty: {it.quantity}
                        {it.freeQuantity ? ` (+${it.freeQuantity}F)` : ''}
                        {!voucher.hidePriceInChallan ? ` × ₹${it.unitPrice.toFixed(2)}` : ''}
                      </span>
                      <span className="font-bold text-slate-900">
                        {voucher.hidePriceInChallan
                          ? `${it.quantity}`
                          : `₹${it.totalAmount.toFixed(2)}`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {!voucher.hidePriceInChallan && (
              <div className="space-y-1 border-b border-dashed border-slate-400 py-2 text-[10px]">
                {voucher.subtotal !== undefined && (
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>₹{voucher.subtotal.toFixed(2)}</span>
                  </div>
                )}
                {voucher.discountAmount !== undefined && voucher.discountAmount > 0 && (
                  <div className="flex justify-between text-rose-700">
                    <span>Discount</span>
                    <span>-₹{voucher.discountAmount.toFixed(2)}</span>
                  </div>
                )}
                {voucher.taxAmount !== undefined && voucher.taxAmount > 0 && (
                  <div className="flex justify-between">
                    <span>GST Tax</span>
                    <span>₹{voucher.taxAmount.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-300 pt-1 text-xs font-bold">
                  <span>TOTAL</span>
                  <span>₹{voucher.totalAmount.toFixed(2)}</span>
                </div>
              </div>
            )}

            {voucher.notesText && (
              <div className="border-b border-dashed border-slate-400 py-1.5 text-[9.5px] text-slate-600 whitespace-pre-line">
                {voucher.notesText}
              </div>
            )}

            <PrintSignatoryBlock
              business={business}
              showSignature={setup.showSignature}
              showDigitalSignature={Boolean(activeDscCert)}
              dscCertificate={activeDscCert}
              showStamp={setup.showStamp}
              compact
              dateLabel={docDateFormatted}
            />
          </div>
        ) : isModernMode ? (
          /* FORMAT 2: MODERN CORPORATE EXECUTIVE */
          <div
            style={{
              width: pageCss.previewWidthCss,
              maxWidth: '100%',
              padding: pageCss.marginCss,
            }}
            className="dgyard-voucher-sheet mx-auto box-border overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-sm"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-indigo-600 pb-5">
              <div className="flex items-start gap-4">
                {setup.showLogo && business.logoDataUrl && (
                  <div className="flex h-16 w-20 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-1.5">
                    <img
                      src={business.logoDataUrl}
                      alt={sellerDisplay}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                )}
                <div>
                  <h2 className="text-xl font-black tracking-tight text-slate-950">{sellerDisplay}</h2>
                  {business.tagline && <div className="text-xs text-slate-500">{business.tagline}</div>}
                  {sellerAddress && <div className="mt-1 text-xs text-slate-600">{sellerAddress}</div>}
                  <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-slate-600">
                    {business.gstin && <span>GSTIN: <strong>{business.gstin}</strong></span>}
                    {business.phone && <span>Ph: {business.phone}</span>}
                    {business.email && <span>{business.email}</span>}
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-indigo-50 px-4 py-3 text-right">
                <div className="text-xs font-black uppercase tracking-wider text-indigo-700">
                  {voucher.docHeading}
                </div>
                <div className="mt-1 text-base font-extrabold text-slate-950">{voucher.docNumber}</div>
                <div className="text-[11px] text-slate-600">Date: {docDateFormatted}</div>
              </div>
            </div>

            <div className="my-4 grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-2">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                  {voucher.partyLabel}
                </div>
                <div className="mt-0.5 text-sm font-bold text-slate-900">{voucher.partyName}</div>
                {voucher.partySublabel && <div className="text-slate-600">{voucher.partySublabel}</div>}
                {voucher.partyAddress && <div className="text-slate-600">{voucher.partyAddress}</div>}
                {voucher.partyGstin && (
                  <div className="mt-0.5 font-semibold text-slate-800">GSTIN: {voucher.partyGstin}</div>
                )}
              </div>
              {voucher.extraMeta && voucher.extraMeta.length > 0 && (
                <div className="space-y-1 sm:text-right">
                  {voucher.extraMeta.map((m) => (
                    <div key={m.label}>
                      <span className="text-slate-500">{m.label}: </span>
                      <span className="font-semibold text-slate-900">{m.value}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <table className="w-full table-fixed border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-slate-200 text-[10.5px] font-bold uppercase text-slate-500">
                  <th className="w-[5%] py-2.5 pr-1.5 text-left">#</th>
                  <th
                    className={`${
                      voucher.hidePriceInChallan
                        ? showHsnCol
                          ? 'w-[68%]'
                          : 'w-[78%]'
                        : showHsnCol
                          ? 'w-[35%]'
                          : 'w-[45%]'
                    } py-2.5 pr-2 text-left`}
                  >
                    Item Description
                  </th>
                  {showHsnCol && (
                    <th className="w-[10%] py-2.5 px-1.5 text-center">HSN</th>
                  )}
                  <th className="w-[7%] py-2.5 px-1.5 text-right">Qty</th>
                  {!voucher.hidePriceInChallan && (
                    <>
                      <th className="w-[11%] py-2.5 px-1.5 text-right">Rate</th>
                      <th className="w-[8%] py-2.5 px-1.5 text-right">Disc%</th>
                      <th className="w-[8%] py-2.5 px-1.5 text-right">GST%</th>
                    </>
                  )}
                  <th className="w-[16%] py-2.5 pl-1.5 text-right">
                    {voucher.hidePriceInChallan ? 'Value' : 'Amount'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {voucher.items.map((it, idx) => (
                  <tr key={it.id}>
                    <td className="py-2.5 pr-1.5 align-top text-slate-400">{idx + 1}</td>
                    <td className="min-w-0 py-2.5 pr-2 align-top break-words [overflow-wrap:anywhere]">
                      <div className="font-semibold text-slate-900 break-words [overflow-wrap:anywhere]">
                        {it.name}
                      </div>
                      {it.sublabel && (
                        <div className="mt-0.5 text-[10px] leading-snug text-slate-500 break-words [overflow-wrap:anywhere]">
                          {it.sublabel.replace(/,\s*/g, ', ')}
                        </div>
                      )}
                    </td>
                    {showHsnCol && (
                      <td className="py-2.5 px-1.5 text-center align-top text-[11px] text-slate-600 break-words [overflow-wrap:anywhere]">
                        {it.hsnCode || '-'}
                      </td>
                    )}
                    <td className="py-2.5 px-1.5 text-right align-top font-semibold tabular-nums">
                      {it.quantity}
                      {it.freeQuantity ? ` (+${it.freeQuantity}F)` : ''}
                    </td>
                    {!voucher.hidePriceInChallan && (
                      <>
                        <td className="py-2.5 px-1.5 text-right align-top tabular-nums break-words">
                          ₹{it.unitPrice.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-1.5 text-right align-top tabular-nums">
                          {it.discountPercent ?? 0}%
                        </td>
                        <td className="py-2.5 px-1.5 text-right align-top tabular-nums">
                          {it.taxPercent ?? 0}%
                        </td>
                      </>
                    )}
                    <td className="py-2.5 pl-1.5 text-right align-top font-bold tabular-nums text-slate-950 break-words">
                      ₹{it.totalAmount.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 text-xs sm:grid-cols-12">
              <div className="space-y-3 sm:col-span-7">
                {voucher.notesText && (
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {voucher.notesLabel || 'Terms & Notes'}
                    </div>
                    <div className="mt-1 whitespace-pre-line text-slate-600">{voucher.notesText}</div>
                  </div>
                )}
                {voucher.showReceiverSignature && (
                  <div className="pt-4">
                    <div className="text-[10px] font-bold uppercase text-slate-500">Receiver Signature</div>
                    <div className="mt-8 w-44 border-t border-dashed border-slate-300 pt-1 text-[10px] text-slate-500">
                      Received in good condition
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-4 sm:col-span-5">
                <div className="space-y-1.5 rounded-xl bg-slate-50 p-4">
                  {voucher.subtotal !== undefined && (
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span className="tabular-nums">₹{voucher.subtotal.toFixed(2)}</span>
                    </div>
                  )}
                  {voucher.discountAmount !== undefined && voucher.discountAmount > 0 && (
                    <div className="flex justify-between text-rose-700">
                      <span>Discount</span>
                      <span className="tabular-nums">-₹{voucher.discountAmount.toFixed(2)}</span>
                    </div>
                  )}
                  {voucher.taxAmount !== undefined && voucher.taxAmount > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>GST Tax</span>
                      <span className="tabular-nums">₹{voucher.taxAmount.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-black text-slate-950">
                    <span>Grand Total</span>
                    <span className="tabular-nums">₹{voucher.totalAmount.toFixed(2)}</span>
                  </div>
                </div>

                <PrintSignatoryBlock
                  business={business}
                  showSignature={setup.showSignature}
                  showDigitalSignature={Boolean(activeDscCert)}
                  dscCertificate={activeDscCert}
                  showStamp={setup.showStamp}
                  dateLabel={docDateFormatted}
                />
              </div>
            </div>
          </div>
        ) : (
          /* FORMAT 1: CLASSIC COMMERCIAL BORDERED GRID */
          <div
            style={{
              width: pageCss.previewWidthCss,
              maxWidth: '100%',
              padding: pageCss.marginCss,
            }}
            className="dgyard-voucher-sheet mx-auto box-border overflow-hidden rounded-lg border border-slate-300 bg-white text-slate-900 shadow-sm"
          >
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-600">
              <span>{voucher.docHeading}</span>
              <span>{voucher.docNumber}</span>
            </div>

            <div className="dgyard-print-block grid grid-cols-1 border border-slate-300 sm:grid-cols-12">
              <div className="flex items-start gap-3 border-b border-slate-300 p-4 sm:col-span-7 sm:border-b-0 sm:border-r">
                {setup.showLogo && business.logoDataUrl && (
                  <div className="flex h-16 w-20 shrink-0 items-center justify-center rounded border border-slate-200 bg-white p-1">
                    <img
                      src={business.logoDataUrl}
                      alt={sellerDisplay}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-extrabold text-slate-900">{sellerDisplay}</h2>
                  {sellerAddress && <div className="text-xs text-slate-700">{sellerAddress}</div>}
                  <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-slate-700">
                    {business.gstin && <span><strong>GSTIN:</strong> {business.gstin}</span>}
                    {business.phone && <span><strong>Ph:</strong> {business.phone}</span>}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-y-1 bg-slate-50/70 p-4 text-xs sm:col-span-5">
                <div className="text-slate-500">Voucher No.</div>
                <div className="text-right font-bold text-slate-900">{voucher.docNumber}</div>
                <div className="text-slate-500">Date</div>
                <div className="text-right font-semibold">{docDateFormatted}</div>
                {voucher.extraMeta?.map((m) => (
                  <React.Fragment key={m.label}>
                    <div className="text-slate-500">{m.label}</div>
                    <div className="text-right font-medium">{m.value}</div>
                  </React.Fragment>
                ))}
              </div>
            </div>

            <div className="dgyard-print-block border-x border-b border-slate-300 bg-white px-4 py-3 text-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {voucher.partyLabel}
              </div>
              <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <span className="text-sm font-bold text-slate-900">{voucher.partyName}</span>
                  {voucher.partySublabel && (
                    <span className="ml-2 text-slate-700">({voucher.partySublabel})</span>
                  )}
                </div>
                {voucher.partyGstin && (
                  <div className="font-semibold text-slate-800">GSTIN: {voucher.partyGstin}</div>
                )}
              </div>
              {voucher.partyAddress && <div className="mt-0.5 text-slate-600">{voucher.partyAddress}</div>}
            </div>

            <table className="w-full table-fixed border-collapse border-x border-b border-slate-300 text-xs">
              <thead className="bg-slate-100 text-[10.5px] font-bold uppercase text-slate-700">
                <tr>
                  <th className="w-[5%] border-b border-r border-slate-300 px-1.5 py-2 text-center">#</th>
                  <th
                    className={`${
                      voucher.hidePriceInChallan
                        ? showHsnCol
                          ? 'w-[68%]'
                          : 'w-[78%]'
                        : showHsnCol
                          ? 'w-[35%]'
                          : 'w-[45%]'
                    } border-b border-r border-slate-300 px-2 py-2 text-left`}
                  >
                    Item Description
                  </th>
                  {showHsnCol && (
                    <th className="w-[10%] border-b border-r border-slate-300 px-1.5 py-2 text-center">
                      HSN/SAC
                    </th>
                  )}
                  <th className="w-[7%] border-b border-r border-slate-300 px-1.5 py-2 text-right">Qty</th>
                  {!voucher.hidePriceInChallan && (
                    <>
                      <th className="w-[11%] border-b border-r border-slate-300 px-1.5 py-2 text-right">Rate</th>
                      <th className="w-[8%] border-b border-r border-slate-300 px-1.5 py-2 text-right">Disc%</th>
                      <th className="w-[8%] border-b border-r border-slate-300 px-1.5 py-2 text-right">GST%</th>
                    </>
                  )}
                  <th className="w-[16%] border-b border-slate-300 px-2 py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {voucher.items.map((it, idx) => (
                  <tr key={it.id} className={idx % 2 === 1 ? 'bg-slate-50/40' : ''}>
                    <td className="border-b border-r border-slate-200 px-1.5 py-2 text-center align-top text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="min-w-0 border-b border-r border-slate-200 px-2 py-2 align-top break-words [overflow-wrap:anywhere]">
                      <div className="font-semibold text-slate-900 break-words [overflow-wrap:anywhere]">
                        {it.name}
                      </div>
                      {it.sublabel && (
                        <div className="mt-0.5 text-[10px] leading-snug text-slate-500 break-words [overflow-wrap:anywhere]">
                          {it.sublabel.replace(/,\s*/g, ', ')}
                        </div>
                      )}
                    </td>
                    {showHsnCol && (
                      <td className="border-b border-r border-slate-200 px-1.5 py-2 text-center align-top text-[11px] text-slate-600 break-words [overflow-wrap:anywhere]">
                        {it.hsnCode || '-'}
                      </td>
                    )}
                    <td className="border-b border-r border-slate-200 px-1.5 py-2 text-right align-top tabular-nums">
                      {it.quantity}
                      {it.freeQuantity ? ` (+${it.freeQuantity}F)` : ''}
                    </td>
                    {!voucher.hidePriceInChallan && (
                      <>
                        <td className="border-b border-r border-slate-200 px-1.5 py-2 text-right align-top tabular-nums break-words">
                          ₹{it.unitPrice.toFixed(2)}
                        </td>
                        <td className="border-b border-r border-slate-200 px-1.5 py-2 text-right align-top tabular-nums">
                          {it.discountPercent ?? 0}%
                        </td>
                        <td className="border-b border-r border-slate-200 px-1.5 py-2 text-right align-top tabular-nums">
                          {it.taxPercent ?? 0}%
                        </td>
                      </>
                    )}
                    <td className="border-b border-slate-200 px-2 py-2 text-right align-top font-semibold tabular-nums break-words">
                      ₹{it.totalAmount.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="dgyard-print-block grid grid-cols-1 border-x border-b border-slate-300 text-xs sm:grid-cols-12">
              <div className="flex flex-col justify-between border-b border-slate-300 p-4 sm:col-span-7 sm:border-b-0 sm:border-r">
                <div className="space-y-3">
                  {!voucher.hidePriceInChallan && (
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Amount Chargeable (in words)
                      </div>
                      <div className="mt-0.5 font-semibold text-slate-900">
                        {amountToIndianWords(voucher.totalAmount)}
                      </div>
                    </div>
                  )}
                  {voucher.notesText && (
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        {voucher.notesLabel || 'Declaration & Terms'}
                      </div>
                      <div className="mt-1 whitespace-pre-line text-slate-600 break-words">{voucher.notesText}</div>
                    </div>
                  )}
                </div>
                {voucher.showReceiverSignature && (
                  <div className="mt-6">
                    <div className="text-[11px] font-semibold text-slate-700">Receiver&apos;s Signature</div>
                    <div className="mt-6 w-44 border-t border-dashed border-slate-400 pt-1 text-[10px] text-slate-500">
                      Received in good condition
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-col justify-between bg-slate-50/50 p-4 sm:col-span-5">
                <div className="space-y-1">
                  {voucher.subtotal !== undefined && (
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span className="tabular-nums">₹{voucher.subtotal.toFixed(2)}</span>
                    </div>
                  )}
                  {voucher.discountAmount !== undefined && voucher.discountAmount > 0 && (
                    <div className="flex justify-between text-rose-700">
                      <span>Discount</span>
                      <span className="tabular-nums">-₹{voucher.discountAmount.toFixed(2)}</span>
                    </div>
                  )}
                  {voucher.taxAmount !== undefined && voucher.taxAmount > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>GST Tax</span>
                      <span className="tabular-nums">₹{voucher.taxAmount.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-slate-300 pt-1.5 text-sm font-extrabold text-slate-900">
                    <span>Total Amount</span>
                    <span className="tabular-nums">₹{voucher.totalAmount.toFixed(2)}</span>
                  </div>
                </div>

                <div className="mt-4">
                  <PrintSignatoryBlock
                    business={business}
                    showSignature={setup.showSignature}
                    showDigitalSignature={Boolean(activeDscCert)}
                    dscCertificate={activeDscCert}
                    showStamp={setup.showStamp}
                    dateLabel={docDateFormatted}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
