'use client';

import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  Mail,
  MessageCircle,
  Printer,
  RotateCcw,
  Settings2,
  Share2,
} from 'lucide-react';
import { PrintSignatoryBlock } from '@/components/print-signatory-block';
import { UpiQrBadge } from '@/components/upi-qr';
import { UsbDscSignButton } from '@/components/usb-dsc-sign-button';
import { downloadInvoicePdf, emailInvoicePdf, whatsappInvoicePdf } from '@/lib/email-share';
import { isInterStateSupply } from '@dgyard/shared';
import type { DesktopDscCertificate } from '@/types/desktop';
import {
  INVOICE_PAGE_SIZE_OPTIONS,
  PRINT_FORMAT_OPTIONS,
  amountToIndianWords,
  formatInvoiceShareMessage,
  parseStoredPageSize,
  resolvePageCssDimensions,
  triggerCleanPrint,
  type InvoiceBusinessProfile,
  type InvoiceMarginPreset,
  type InvoiceOrientation,
  type InvoicePagePreset,
  type InvoicePageSetup,
  type PrintFormatTemplate,
  type PrintableInvoice,
} from '@/lib/invoice-print';

const LOCAL_PAGE_SETUP_KEY = 'dgyard_invoice_page_setup_v1';

export function InvoicePrintView({
  invoice,
  business,
  initialSetup,
  disableStorageSync = false,
  onBack,
  onGoodsReturn,
}: {
  invoice: PrintableInvoice;
  business: InvoiceBusinessProfile;
  initialSetup?: Partial<InvoicePageSetup>;
  disableStorageSync?: boolean;
  onBack: () => void;
  onGoodsReturn?: (inv: PrintableInvoice) => void;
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
      showHsn: invoice.isGstInvoice,
      showFreeQty: true,
      showGstSplit: invoice.isGstInvoice,
      showTerms: true,
      showSignature: true,
      showDigitalSignature: false,
      showStamp: true,
      copyLabel: 'Original for Recipient',
    };
    if (!disableStorageSync && typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(LOCAL_PAGE_SETUP_KEY);
        if (saved) {
          return {
            ...base,
            ...(JSON.parse(saved) as Partial<InvoicePageSetup>),
            ...(initialSetup ?? {}),
            showDigitalSignature: false,
          };
        }
      } catch {
        // ignore invalid saved setup
      }
    }
    return {
      ...base,
      ...(initialSetup ?? {}),
      showDigitalSignature: false,
    };
  });

  const [showPageSetup, setShowPageSetup] = useState(true);
  const [copiedBill, setCopiedBill] = useState(false);
  const [activeDscCert, setActiveDscCert] = useState<DesktopDscCertificate | null>(null);
  const [irnQrSvg, setIrnQrSvg] = useState('');

  useEffect(() => {
    const raw = invoice.signedQrCode?.trim();
    if (!raw) {
      setIrnQrSvg('');
      return;
    }
    let active = true;
    void QRCode.toString(raw, { type: 'svg', margin: 1, width: 76 })
      .then((svg) => {
        if (active) setIrnQrSvg(svg);
      })
      .catch(() => {
        if (active) setIrnQrSvg('');
      });
    return () => {
      active = false;
    };
  }, [invoice.signedQrCode]);

  useEffect(() => {
    if (disableStorageSync || typeof window === 'undefined') return;
    try {
      localStorage.setItem(LOCAL_PAGE_SETUP_KEY, JSON.stringify(setup));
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
  const sellerAddressLine = [business.address, business.city, business.state, business.pinCode]
    .filter(Boolean)
    .join(', ');
  const dealerAddressObj = invoice.dealer.addresses?.[0];
  const dealerAddressLine = dealerAddressObj
    ? [
        dealerAddressObj.addressLine,
        dealerAddressObj.city,
        dealerAddressObj.state,
        dealerAddressObj.pinCode,
      ]
        .filter(Boolean)
        .join(', ')
    : '';

  const totalQty = invoice.items.reduce((sum, it) => sum + it.quantity, 0);
  const totalFree = invoice.items.reduce((sum, it) => sum + (it.freeQuantity || 0), 0);
  const hasAnyFree = setup.showFreeQty && totalFree > 0;
  const taxableSubtotal = invoice.items.reduce(
    (sum, item) => sum + item.totalAmount - item.taxAmount,
    0,
  );
  const interStateSupply =
    (invoice.igstAmount ?? 0) > 0 ||
    isInterStateSupply(
      business.gstin,
      business.state,
      invoice.dealer.gstin,
      dealerAddressObj?.state,
    );
  const cgst = invoice.cgstAmount ?? (interStateSupply ? 0 : invoice.taxAmount / 2);
  const sgst = invoice.sgstAmount ?? (interStateSupply ? 0 : invoice.taxAmount - cgst);
  const igst = invoice.igstAmount ?? (interStateSupply ? invoice.taxAmount : 0);

  async function handleCopyShareText() {
    const text = formatInvoiceShareMessage(invoice, business);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBill(true);
      setTimeout(() => setCopiedBill(false), 2000);
    } catch {
      // Fallback textarea copy
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedBill(true);
      setTimeout(() => setCopiedBill(false), 2000);
    }
  }

  async function handleNativeShare() {
    await whatsappInvoicePdf(invoice, business, setup);
  }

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
          .dgyard-bill-sheet {
            width: 100% !important;
            max-width: 100% !important;
            box-shadow: none !important;
            margin: 0 !important;
            padding: ${pageCss.isThermal ? '6px' : '12px'} !important;
          }
          .dgyard-bill-sheet tr,
          .dgyard-print-block {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .dgyard-bill-sheet table {
            width: 100% !important;
            table-layout: fixed !important;
            break-inside: auto !important;
            page-break-inside: auto !important;
          }
          .dgyard-bill-sheet thead {
            display: table-header-group !important;
          }
          .dgyard-bill-sheet tbody {
            break-inside: auto !important;
          }
          .dgyard-bill-sheet tbody tr {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .dgyard-bill-sheet th,
          .dgyard-bill-sheet td {
            overflow-wrap: anywhere !important;
            word-break: normal !important;
          }
        }
      `}</style>

      {/* Action & Page Setup Toolbar (Hidden during Print/PDF) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm print:hidden space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Back to List
            </button>
            <button
              type="button"
              onClick={() => setShowPageSetup((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                showPageSetup
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              Page Setup ({setup.preset === 'CUSTOM' ? `${setup.customWidthMm}×${setup.customHeightMm}mm` : setup.preset.replace('_', ' ')})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onGoodsReturn && invoice.status !== 'CANCELLED' && (
              <button
                type="button"
                onClick={() => onGoodsReturn(invoice)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Goods Return
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopyShareText()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {copiedBill ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Copied Bill
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Bill
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void whatsappInvoicePdf(invoice, business, setup)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              WhatsApp PDF
            </button>
            <button
              type="button"
              onClick={() => void emailInvoicePdf(invoice, business, setup)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              <Mail className="h-3.5 w-3.5" />
              Email PDF
            </button>
            <button
              type="button"
              onClick={() => void downloadInvoicePdf(invoice, business, setup)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </button>
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share PDF
            </button>
            <UsbDscSignButton
              defaultFilename={`${invoice.invoiceNumber}-Signed`}
              reason={invoice.isGstInvoice ? 'GST Tax Invoice Authentication' : 'Bill of Supply'}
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

        {showPageSetup && (
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs sm:grid-cols-2 lg:grid-cols-6">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">Bill Format (3 Styles)</label>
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

            {setup.preset === 'CUSTOM' ? (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Width (mm)</label>
                  <input
                    type="number"
                    min={48}
                    max={450}
                    value={setup.customWidthMm}
                    onChange={(e) =>
                      setSetup((s) => ({
                        ...s,
                        customWidthMm: Number(e.target.value) || 210,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700">Height (mm)</label>
                  <input
                    type="number"
                    min={80}
                    max={600}
                    value={setup.customHeightMm}
                    onChange={(e) =>
                      setSetup((s) => ({
                        ...s,
                        customHeightMm: Number(e.target.value) || 297,
                      }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="mb-1 block font-semibold text-slate-700">Orientation</label>
                <select
                  disabled={setup.preset === 'THERMAL_80' || setup.preset === 'THERMAL_58'}
                  value={setup.orientation}
                  onChange={(e) =>
                    setSetup((s) => ({
                      ...s,
                      orientation: e.target.value as InvoiceOrientation,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 disabled:opacity-50"
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block font-semibold text-slate-700">Page Margins</label>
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

            <div>
              <label className="mb-1 block font-semibold text-slate-700">Copy Header</label>
              <select
                value={setup.copyLabel}
                onChange={(e) => setSetup((s) => ({ ...s, copyLabel: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="Original for Recipient">Original for Recipient</option>
                <option value="Duplicate for Transporter">Duplicate for Transporter</option>
                <option value="Triplicate for Supplier">Triplicate for Supplier</option>
                <option value="">None</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-4 sm:col-span-2 lg:col-span-1 lg:pt-0">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={setup.showLogo}
                  onChange={(e) => setSetup((s) => ({ ...s, showLogo: e.target.checked }))}
                />
                <span>Logo</span>
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={setup.showHsn}
                  onChange={(e) => setSetup((s) => ({ ...s, showHsn: e.target.checked }))}
                />
                <span>HSN</span>
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={setup.showGstSplit}
                  onChange={(e) => setSetup((s) => ({ ...s, showGstSplit: e.target.checked }))}
                />
                <span>GST Split</span>
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={setup.showTerms}
                  onChange={(e) => setSetup((s) => ({ ...s, showTerms: e.target.checked }))}
                />
                <span>Footer</span>
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={setup.showSignature}
                  onChange={(e) => setSetup((s) => ({ ...s, showSignature: e.target.checked }))}
                />
                <span>Signature</span>
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={setup.showStamp}
                  onChange={(e) => setSetup((s) => ({ ...s, showStamp: e.target.checked }))}
                />
                <span>Stamp</span>
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Actual Printable Sheet */}
      <div className="dgyard-print-page-wrap overflow-x-auto px-2 py-3 print:overflow-visible print:p-0">
        {pageCss.isThermal || setup.template === 'COMPACT' ? (
          /* ================= FORMAT 3: COMPACT / THERMAL RECEIPT ================= */
          <div
            style={{ width: pageCss.isThermal ? pageCss.previewWidthCss : '440px', maxWidth: '100%' }}
            className="dgyard-bill-sheet mx-auto rounded-lg border border-slate-300 bg-white p-4 font-mono text-[11px] leading-tight text-slate-900 shadow-sm"
          >
            <div className="border-b border-dashed border-slate-400 pb-2 text-center">
              {setup.showLogo && business.logoDataUrl && (
                <img
                  src={business.logoDataUrl}
                  alt={business.name}
                  className="mx-auto mb-1.5 max-h-12 max-w-[140px] object-contain"
                />
              )}
              <div className="text-sm font-bold uppercase">{business.name}</div>
              {business.tagline && <div className="text-[10px]">{business.tagline}</div>}
              {sellerAddressLine && <div className="mt-0.5 text-[10px]">{sellerAddressLine}</div>}
              {business.phone && <div className="text-[10px]">Ph: {business.phone}</div>}
              {business.gstin && (
                <div className="text-[10px] font-bold">GSTIN: {business.gstin}</div>
              )}
              <div className="mt-1 inline-block border border-slate-700 px-2 py-0.5 text-[10px] font-bold">
                {invoice.isGstInvoice ? 'TAX INVOICE' : 'BILL OF SUPPLY'}
              </div>
            </div>

            <div className="space-y-0.5 border-b border-dashed border-slate-400 py-1.5 text-[10px]">
              <div className="flex justify-between">
                <span>Bill: {invoice.invoiceNumber}</span>
                <span>{new Date(invoice.invoiceDate).toLocaleDateString('en-IN')}</span>
              </div>
              <div className="font-bold">Party: {invoice.dealer.shopName}</div>
              <div>
                {invoice.dealer.name} • {invoice.dealer.mobile}
              </div>
              {invoice.dealer.gstin && <div>GSTIN: {invoice.dealer.gstin}</div>}
            </div>

            <div className="border-b border-dashed border-slate-400 py-1.5">
              <div className="mb-1 flex justify-between border-b border-slate-300 pb-0.5 text-[10px] font-bold">
                <span>ITEM</span>
                <span>AMT</span>
              </div>
              <div className="space-y-1.5">
                {invoice.items.map((it, i) => (
                  <div key={it.id} className="text-[10px]">
                    <div className="font-semibold break-words [overflow-wrap:anywhere]">
                      {i + 1}. {it.product.name}
                    </div>
                    {(it.variantLabel || it.serialNumbers) && (
                      <div className="text-[9px] text-slate-500 break-words [overflow-wrap:anywhere]">
                        {[
                          it.variantLabel || null,
                          it.serialNumbers
                            ? `S/N: ${it.serialNumbers.replace(/,\s*/g, ', ')}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' • ')}
                      </div>
                    )}
                    <div className="flex justify-between text-slate-700">
                      <span>
                        {it.quantity}
                        {it.freeQuantity > 0 ? `+${it.freeQuantity}F` : ''} × ₹
                        {it.unitPrice.toFixed(2)}
                        {it.taxAmount > 0 ? ` (+Tax ₹${it.taxAmount.toFixed(2)})` : ''}
                      </span>
                      <span className="font-bold text-slate-900">
                        ₹{it.totalAmount.toFixed(2)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-0.5 border-b border-dashed border-slate-400 py-1.5 text-[10px]">
              <div className="flex justify-between">
                <span>Qty: {totalQty}{totalFree > 0 ? ` (+${totalFree} Free)` : ''}</span>
                <span>Sub: ₹{invoice.subtotal.toFixed(2)}</span>
              </div>
              {invoice.discountAmount > 0 && (
                <div className="flex justify-between">
                  <span>Discount</span>
                  <span>-₹{invoice.discountAmount.toFixed(2)}</span>
                </div>
              )}
              {(invoice.isGstInvoice || invoice.taxAmount > 0) && (
                interStateSupply ? (
                  <div className="flex justify-between">
                    <span>IGST</span>
                    <span>₹{igst.toFixed(2)}</span>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <span>CGST</span>
                      <span>₹{cgst.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>SGST</span>
                      <span>₹{sgst.toFixed(2)}</span>
                    </div>
                  </>
                )
              )}
              <div className="mt-1 flex justify-between border-t border-slate-300 pt-1 text-xs font-bold">
                <span>NET PAYABLE</span>
                <span>₹{invoice.totalAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>Paid: ₹{invoice.paidAmount.toFixed(2)}</span>
                <span>Bal: ₹{invoice.balanceAmount.toFixed(2)}</span>
              </div>
            </div>

                {irnQrSvg && (
                  <div className="shrink-0 text-center">
                    <div
                      className="rounded border border-slate-300 bg-white p-1"
                      dangerouslySetInnerHTML={{ __html: irnQrSvg }}
                    />
                    <div className="mt-0.5 text-[8px] font-bold uppercase text-slate-600">
                      E-Invoice QR
                    </div>
                  </div>
                )}
                {(business.paymentQrDataUrl || business.upiId) && invoice.balanceAmount > 0 && (
              <div className="flex justify-center border-b border-dashed border-slate-400 py-2">
                <UpiQrBadge
                  upiId={business.upiId}
                  payeeName={business.upiPayeeName || business.name || 'Authorized Company'}
                  amount={invoice.balanceAmount}
                  reference={invoice.invoiceNumber}
                  customQrDataUrl={business.paymentQrDataUrl}
                  size={84}
                />
              </div>
            )}

            {setup.showTerms && (
              <div className="pt-2 text-center text-[9px] text-slate-600">
                {business.invoiceFooterNote && (
                  <div className="mb-1 whitespace-pre-line">{business.invoiceFooterNote}</div>
                )}
                <div>*** Thank You! Visit Again ***</div>
              </div>
            )}

            <PrintSignatoryBlock
              business={business}
              showSignature={setup.showSignature}
              showDigitalSignature={Boolean(activeDscCert)}
              dscCertificate={activeDscCert}
              showStamp={setup.showStamp}
              compact
              dateLabel={new Date(invoice.invoiceDate).toLocaleDateString('en-IN')}
            />
          </div>
        ) : (
          /* ================= FORMAT 1 & 2: CLASSIC GST OR MODERN EXECUTIVE ================= */
          <div
            style={{
              width: pageCss.previewWidthCss,
              maxWidth: '100%',
              padding: pageCss.marginCss,
            }}
            className={`dgyard-bill-sheet mx-auto box-border overflow-hidden bg-white text-slate-900 shadow-sm ${
              setup.template === 'MODERN'
                ? 'rounded-xl border-t-4 border-x border-b border-indigo-600'
                : 'rounded-lg border border-slate-300'
            }`}
          >
            {/* Copy Header & Top Strip */}
            <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <span>{invoice.isGstInvoice ? 'GST Tax Invoice' : 'Bill of Supply'}</span>
              {setup.copyLabel && <span>{setup.copyLabel}</span>}
            </div>

            {/* Seller & Invoice Header Box */}
            <div className="dgyard-print-block grid grid-cols-1 border border-slate-300 sm:grid-cols-12">
              <div className="flex items-start gap-4 border-b border-slate-300 p-4 sm:col-span-7 sm:border-b-0 sm:border-r">
                {setup.showLogo && business.logoDataUrl && (
                  <div className="flex h-20 w-24 shrink-0 items-center justify-center rounded border border-slate-200 bg-white p-1.5">
                    <img
                      src={business.logoDataUrl}
                      alt={business.name}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-extrabold tracking-tight text-slate-900">
                    {business.name || 'Authorized Company'}
                  </h2>
                  {business.legalName && business.legalName !== business.name && (
                    <div className="text-[11px] font-medium text-slate-600">
                      {business.legalName}
                    </div>
                  )}
                  {business.tagline && (
                    <div className="text-[11px] text-slate-500">{business.tagline}</div>
                  )}
                  {sellerAddressLine && (
                    <div className="mt-1 text-xs text-slate-700">{sellerAddressLine}</div>
                  )}
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-slate-700">
                    {business.gstin && (
                      <span>
                        <strong>GSTIN:</strong> {business.gstin}
                      </span>
                    )}
                    {business.phone && (
                      <span>
                        <strong>Phone:</strong> {business.phone}
                      </span>
                    )}
                    {business.email && (
                      <span>
                        <strong>Email:</strong> {business.email}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-y-1.5 bg-slate-50/70 p-4 text-xs sm:col-span-5">
                <div className="text-slate-500">Invoice No.</div>
                <div className="text-right font-bold text-slate-900">{invoice.invoiceNumber}</div>

                <div className="text-slate-500">Invoice Date</div>
                <div className="text-right font-semibold">
                  {new Date(invoice.invoiceDate).toLocaleDateString('en-IN')}
                </div>

                {invoice.salesOrder?.orderNumber && (
                  <>
                    <div className="text-slate-500">Order Ref</div>
                    <div className="text-right font-medium">{invoice.salesOrder.orderNumber}</div>
                  </>
                )}

                {invoice.godown?.name && (
                  <>
                    <div className="text-slate-500">Dispatch From</div>
                    <div className="text-right font-medium">{invoice.godown.name}</div>
                  </>
                )}

                {invoice.ewayBillNumber && (
                  <>
                    <div className="text-slate-500">E-Way Bill</div>
                    <div className="text-right font-semibold">{invoice.ewayBillNumber}</div>
                  </>
                )}

                {invoice.isReverseCharge && (
                  <>
                    <div className="text-slate-500">Reverse Charge</div>
                    <div className="text-right font-semibold">Yes (RCM)</div>
                  </>
                )}

                {invoice.irn && (
                  <>
                    <div className="text-slate-500">E-Invoice IRN</div>
                    <div className="truncate text-right font-mono text-[10px] font-semibold" title={invoice.irn}>
                      {invoice.irn.slice(0, 16)}…
                    </div>
                  </>
                )}

                <div className="text-slate-500">Status</div>
                <div className="text-right font-semibold">{invoice.status}</div>
              </div>
            </div>

            {/* Billed To Party Box */}
            <div className="dgyard-print-block border-x border-b border-slate-300 bg-white px-4 py-3 text-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Billed To / Buyer Details
              </div>
              <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <span className="text-sm font-bold text-slate-900">
                    {invoice.dealer.shopName}
                  </span>
                  <span className="ml-2 text-slate-700">
                    ({invoice.dealer.name} • {invoice.dealer.mobile})
                  </span>
                </div>
                {invoice.dealer.gstin && (
                  <div className="font-semibold text-slate-800">
                    Party GSTIN: {invoice.dealer.gstin}
                  </div>
                )}
              </div>
              {dealerAddressLine && (
                <div className="mt-0.5 text-slate-600">{dealerAddressLine}</div>
              )}
            </div>

            {/* Line Items Table */}
            <table className="w-full table-fixed border-collapse border-x border-b border-slate-300 text-xs">
              <thead className="bg-slate-100 text-[10.5px] font-bold uppercase text-slate-700">
                <tr>
                  <th className="w-[4.5%] border-b border-r border-slate-300 px-1 py-2 text-center">#</th>
                  <th
                    className={`${
                      setup.showHsn && hasAnyFree
                        ? 'w-[30.5%]'
                        : setup.showHsn
                          ? 'w-[36%]'
                          : hasAnyFree
                            ? 'w-[41.5%]'
                            : 'w-[47.5%]'
                    } border-b border-r border-slate-300 px-2 py-2 text-left`}
                  >
                    Description of Goods
                  </th>
                  {setup.showHsn && (
                    <th className="w-[11.5%] border-b border-r border-slate-300 px-1 py-2 text-center">
                      HSN/SAC
                    </th>
                  )}
                  <th className="w-[5.5%] border-b border-r border-slate-300 px-1 py-2 text-right">Qty</th>
                  {hasAnyFree && (
                    <th className="w-[5.5%] border-b border-r border-slate-300 px-1 py-2 text-right">
                      Free
                    </th>
                  )}
                  <th className="w-[10.5%] border-b border-r border-slate-300 px-1.5 py-2 text-right">Rate</th>
                  <th className="w-[9%] border-b border-r border-slate-300 px-1.5 py-2 text-right">Disc</th>
                  <th className="w-[10%] border-b border-r border-slate-300 px-1.5 py-2 text-right">
                    {invoice.isGstInvoice ? 'GST Tax' : 'Tax'}
                  </th>
                  <th className="w-[13%] border-b border-slate-300 px-2 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {invoice.items.map((it, idx) => (
                  <tr key={it.id} className={idx % 2 === 1 ? 'bg-slate-50/40' : ''}>
                    <td className="border-b border-r border-slate-200 px-1.5 py-2 text-center align-top text-slate-500">
                      {idx + 1}
                    </td>
                    <td className="min-w-0 border-b border-r border-slate-200 px-2 py-2 align-top break-words [overflow-wrap:anywhere]">
                      <div className="font-semibold text-slate-900 break-words [overflow-wrap:anywhere]">
                        {it.product.name}
                      </div>
                      <div className="mt-0.5 text-[10px] leading-snug text-slate-500 break-words [overflow-wrap:anywhere]">
                        SKU: {it.product.sku}
                        {it.variantLabel ? ` • ${it.variantLabel}` : ''}
                        {it.serialNumbers
                          ? ` • S/N: ${it.serialNumbers.replace(/,\s*/g, ', ')}`
                          : ''}
                      </div>
                    </td>
                    {setup.showHsn && (
                      <td className="border-b border-r border-slate-200 px-1.5 py-2 text-center align-top text-[11px] text-slate-600 break-words [overflow-wrap:anywhere]">
                        {it.product.isService ? it.product.sacCode || '-' : it.product.hsnCode || '-'}
                      </td>
                    )}
                    <td className="border-b border-r border-slate-200 px-1.5 py-2 text-right align-top tabular-nums">
                      {it.quantity}
                    </td>
                    {hasAnyFree && (
                      <td className="border-b border-r border-slate-200 px-1.5 py-2 text-right align-top tabular-nums text-emerald-700">
                        {it.freeQuantity > 0 ? `+${it.freeQuantity}` : '-'}
                      </td>
                    )}
                    <td className="border-b border-r border-slate-200 px-1.5 py-2 text-right align-top tabular-nums break-words">
                      ₹{it.unitPrice.toFixed(2)}
                    </td>
                    <td className="border-b border-r border-slate-200 px-1.5 py-2 text-right align-top tabular-nums text-slate-600 break-words">
                      ₹{(it.discountAmount || 0).toFixed(2)}
                    </td>
                    <td className="border-b border-r border-slate-200 px-1.5 py-2 text-right align-top tabular-nums text-slate-600 break-words">
                      ₹{(it.taxAmount || 0).toFixed(2)}
                    </td>
                    <td className="border-b border-slate-200 px-2 py-2 text-right align-top font-semibold tabular-nums break-words">
                      ₹{it.totalAmount.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Summary + Amount in Words */}
            <div className="dgyard-print-block grid grid-cols-1 border-x border-b border-slate-300 sm:grid-cols-12">
              <div className="flex flex-col justify-between border-b border-slate-300 p-4 text-xs sm:col-span-7 sm:border-b-0 sm:border-r">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Total Quantity
                  </div>
                  <div className="mt-0.5 font-semibold text-slate-800">
                    {totalQty} Units{totalFree > 0 ? ` (+${totalFree} Free Units)` : ''}
                  </div>
                </div>
                <div className="mt-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Amount Chargeable (in words)
                  </div>
                  <div className="mt-0.5 font-semibold text-slate-900">
                    {amountToIndianWords(invoice.totalAmount)}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 bg-slate-50/60 p-4 text-xs sm:col-span-5">
                <div className="flex justify-between">
                  <span className="text-slate-600">Taxable Subtotal</span>
                  <span className="font-medium tabular-nums">₹{taxableSubtotal.toFixed(2)}</span>
                </div>
                {invoice.discountAmount > 0 && (
                  <div className="flex justify-between text-rose-700">
                    <span>Discount</span>
                    <span className="tabular-nums">-₹{invoice.discountAmount.toFixed(2)}</span>
                  </div>
                )}
                {(invoice.isGstInvoice || invoice.taxAmount > 0) &&
                  (setup.showGstSplit && invoice.isGstInvoice ? (
                    <>
                      {interStateSupply ? (
                        <div className="flex justify-between text-slate-600">
                          <span>IGST</span>
                          <span className="tabular-nums">₹{igst.toFixed(2)}</span>
                        </div>
                      ) : (
                        <>
                          <div className="flex justify-between text-slate-600">
                            <span>CGST</span>
                            <span className="tabular-nums">₹{cgst.toFixed(2)}</span>
                          </div>
                          <div className="flex justify-between text-slate-600">
                            <span>SGST</span>
                            <span className="tabular-nums">₹{sgst.toFixed(2)}</span>
                          </div>
                        </>
                      )}
                    </>
                  ) : (
                    <div className="flex justify-between text-slate-600">
                      <span>GST Tax</span>
                      <span className="tabular-nums">₹{invoice.taxAmount.toFixed(2)}</span>
                    </div>
                  ))}
                {(invoice.tdsAmount ?? 0) > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Less: TDS Deducted</span>
                    <span className="tabular-nums">-₹{(invoice.tdsAmount ?? 0).toFixed(2)}</span>
                  </div>
                )}
                {(invoice.tcsAmount ?? 0) > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Add: TCS Collected</span>
                    <span className="tabular-nums">+₹{(invoice.tcsAmount ?? 0).toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-300 pt-1.5 text-sm font-extrabold text-slate-900">
                  <span>Grand Total</span>
                  <span className="tabular-nums">₹{invoice.totalAmount.toFixed(2)}</span>
                </div>
                {invoice.currencyCode && invoice.currencyCode !== 'INR' && Number(invoice.foreignTotalAmount) > 0 && (
                  <div className="flex justify-between text-[11px] font-semibold text-indigo-700">
                    <span>{invoice.currencyCode} (@ {Number(invoice.exchangeRate || 1)})</span>
                    <span className="tabular-nums">
                      {invoice.currencyCode} {Number(invoice.foreignTotalAmount).toFixed(2)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-[11px] text-emerald-700">
                  <span>Paid Amount</span>
                  <span className="font-semibold tabular-nums">
                    ₹{invoice.paidAmount.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-[11px] text-amber-700">
                  <span>Balance Due</span>
                  <span className="font-bold tabular-nums">
                    ₹{invoice.balanceAmount.toFixed(2)}
                  </span>
                </div>
              </div>
            </div>

            {/* Terms, UPI QR & Signatory */}
            <div className="dgyard-print-block grid grid-cols-1 border-x border-b border-slate-300 text-xs sm:grid-cols-12">
              <div className="flex items-start justify-between gap-3 border-b border-slate-300 p-4 sm:col-span-7 sm:border-b-0 sm:border-r">
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Declaration &amp; Terms
                  </div>
                  <div className="mt-1 whitespace-pre-line text-[11px] text-slate-600">
                    {setup.showTerms && business.invoiceFooterNote?.trim()
                      ? business.invoiceFooterNote.trim()
                      : '1. Goods once sold will not be taken back without prior approval.\n2. We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.'}
                  </div>
                </div>
                {irnQrSvg && (
                  <div className="shrink-0 text-center">
                    <div
                      className="rounded border border-slate-300 bg-white p-1"
                      dangerouslySetInnerHTML={{ __html: irnQrSvg }}
                    />
                    <div className="mt-0.5 text-[8px] font-bold uppercase text-slate-600">
                      E-Invoice QR
                    </div>
                  </div>
                )}
                {(business.paymentQrDataUrl || business.upiId) && invoice.balanceAmount > 0 && (
                  <div className="shrink-0">
                    <UpiQrBadge
                      upiId={business.upiId}
                      payeeName={business.upiPayeeName || business.name || 'Authorized Company'}
                      amount={invoice.balanceAmount}
                      reference={invoice.invoiceNumber}
                      customQrDataUrl={business.paymentQrDataUrl}
                      size={88}
                    />
                  </div>
                )}
              </div>
              <div className="p-4 sm:col-span-5">
                <PrintSignatoryBlock
                  business={business}
                  showSignature={setup.showSignature}
                  showDigitalSignature={Boolean(activeDscCert)}
                  dscCertificate={activeDscCert}
                  showStamp={setup.showStamp}
                  dateLabel={new Date(invoice.invoiceDate).toLocaleDateString('en-IN')}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
