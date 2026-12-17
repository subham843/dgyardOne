'use client';

import React, { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { jsPDF } from 'jspdf';
import type { InvoiceBusinessProfile, PrintableInvoice } from './invoice-print';
import type { LedgerPageSetup, TallyLedgerData } from './ledger-print';
import { buildTallyLedgerPrintHtml } from './ledger-print';
import type { GeneratedPdfResult, PrintableVoucherPdfInput } from './pdf-generator';
import type { PrintableVoucherData } from '@/components/voucher-print-view';

type PagePreset = 'A4' | 'A5' | 'LETTER' | 'THERMAL_80' | 'THERMAL_58' | 'CUSTOM';
type PageSetup = {
  preset?: PagePreset;
  customWidthMm?: number;
  customHeightMm?: number;
  orientation?: 'portrait' | 'landscape';
  margin?: 'compact' | 'normal' | 'wide';
  template?: 'CLASSIC' | 'MODERN' | 'COMPACT';
};

const MM_TO_CSS_PX = 96 / 25.4;

function getStoredSetup(
  key: string,
  business: InvoiceBusinessProfile | null | undefined,
): PageSetup {
  const rawPageSize = business?.invoicePageSize?.trim().toUpperCase();
  const setup: PageSetup = {
    preset: 'A4',
    customWidthMm: 210,
    customHeightMm: 297,
    orientation: 'portrait',
    margin: 'normal',
    template: business?.defaultPrintFormat || 'CLASSIC',
  };

  if (rawPageSize === 'A4' || rawPageSize === 'A5' || rawPageSize === 'LETTER' ||
      rawPageSize === 'THERMAL_80' || rawPageSize === 'THERMAL_58') {
    setup.preset = rawPageSize;
  } else if (rawPageSize?.startsWith('CUSTOM:')) {
    const [width, height] = rawPageSize.slice(7).split('X').map(Number);
    if (Number.isFinite(width) && Number.isFinite(height)) {
      setup.preset = 'CUSTOM';
      setup.customWidthMm = width;
      setup.customHeightMm = height;
    }
  }

  try {
    const saved = localStorage.getItem(key);
    if (saved) {
      const parsed = JSON.parse(saved) as PageSetup;
      if (
        parsed.preset === 'A4' ||
        parsed.preset === 'A5' ||
        parsed.preset === 'LETTER' ||
        parsed.preset === 'THERMAL_80' ||
        parsed.preset === 'THERMAL_58' ||
        parsed.preset === 'CUSTOM'
      ) {
        Object.assign(setup, parsed);
      }
    }
  } catch {
    // Ignore invalid locally saved print settings and use the company defaults.
  }

  return setup;
}

function getPageDimensions(setup: PageSetup, contentHeightPx = 0) {
  const preset = setup.preset || 'A4';
  const dimensions: Record<'A4' | 'A5' | 'LETTER', [number, number]> = {
    A4: [210, 297],
    A5: [148, 210],
    LETTER: [216, 279],
  };

  let [widthMm, heightMm] =
    preset === 'CUSTOM'
      ? [
          Math.max(48, Math.min(450, Number(setup.customWidthMm) || 210)),
          Math.max(80, Math.min(600, Number(setup.customHeightMm) || 297)),
        ]
      : preset === 'THERMAL_80'
        ? [80, 297]
        : preset === 'THERMAL_58'
          ? [58, 297]
          : dimensions[preset];

  if (setup.orientation === 'landscape' && preset !== 'THERMAL_80' && preset !== 'THERMAL_58') {
    [widthMm, heightMm] = [Math.max(widthMm, heightMm), Math.min(widthMm, heightMm)];
  }

  const thermal = preset === 'THERMAL_80' || preset === 'THERMAL_58' ||
    (preset === 'CUSTOM' && widthMm < 120);
  const marginMm = thermal
    ? widthMm <= 60 ? 2 : 3
    : setup.margin === 'compact'
      ? 6
      : setup.margin === 'wide'
        ? 18
        : 12;

  if (thermal && contentHeightPx > 0) {
    heightMm = Math.max(80, contentHeightPx / MM_TO_CSS_PX + marginMm * 2);
  }

  return { widthMm, heightMm, marginMm };
}

function makePdf(doc: jsPDF, name: string): GeneratedPdfResult {
  const safeName = name.replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 72);
  const filename = `${safeName || 'Document'}.pdf`;
  const blob = doc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });
  const dataUri = doc.output('datauristring');
  const base64 = dataUri.includes('base64,') ? dataUri.split('base64,')[1] : '';
  return { blob, file, base64, filename };
}

function waitForFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

async function waitForImages(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        img.addEventListener('load', () => resolve(), { once: true });
        img.addEventListener('error', () => resolve(), { once: true });
        window.setTimeout(resolve, 1500);
      });
    }),
  );
}

function createPdf(
  source: HTMLElement,
  filename: string,
  page: { widthMm: number; heightMm: number; marginMm: number },
  renderRootId?: string,
) {
  const rectWidth = Math.ceil(source.getBoundingClientRect().width);
  const sourceWidth = Math.max(rectWidth, source.clientWidth || rectWidth);
  const contentWidthMm = page.widthMm - page.marginMm * 2;
  if (contentWidthMm <= 0) {
    throw new Error('The selected print width is too small to create a PDF.');
  }

  const doc = new jsPDF({
    unit: 'mm',
    format: [page.widthMm, page.heightMm],
    orientation: page.widthMm > page.heightMm ? 'landscape' : 'portrait',
  });

  return new Promise<GeneratedPdfResult>((resolve, reject) => {
    try {
      doc.html(source, {
        x: 0,
        y: 0,
        width: contentWidthMm,
        windowWidth: sourceWidth,
        autoPaging: 'text',
        margin: [page.marginMm, page.marginMm, page.marginMm, page.marginMm],
        html2canvas: {
          backgroundColor: '#ffffff',
          scale: 2,
          useCORS: true,
          logging: false,
          onclone: (clonedDocument) => {
            if (!renderRootId) return;
            const root = clonedDocument.getElementById(renderRootId);
            if (root) {
              root.style.opacity = '1';
              root.style.zIndex = '1';
            }
          },
        },
      }).then(
        () => resolve(makePdf(doc, filename)),
        reject,
      );
    } catch (error) {
      reject(error);
    }
  });
}

async function renderComponentPdf(
  view: React.ReactNode,
  selector: string,
  filename: string,
  pageSetup: PageSetup,
): Promise<GeneratedPdfResult> {
  const dimensions = getPageDimensions(pageSetup);
  const rootId = `dgyard-print-pdf-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const host = document.createElement('div');
  host.id = rootId;
  host.dataset.pdfRenderRoot = 'true';
  host.style.cssText = [
    'position:fixed',
    'top:0',
    'left:0',
    `width:${dimensions.widthMm * MM_TO_CSS_PX}px`,
    'height:auto',
    'overflow:visible',
    'opacity:0',
    'z-index:-1',
    'pointer-events:none',
    'background:#fff',
  ].join(';');
  document.body.appendChild(host);

  const root = createRoot(host);
  try {
    root.render(view);
    await waitForFrame();
    if (document.fonts?.ready) await document.fonts.ready;
    const sheet = host.querySelector<HTMLElement>(selector);
    if (!sheet) throw new Error('Could not render the document print layout for PDF sharing.');
    await waitForImages(sheet);
    const setup = { ...pageSetup };
    const page = getPageDimensions(setup, sheet.scrollHeight);
    const contentWidth = Math.max(1, Math.round((page.widthMm - page.marginMm * 2) * MM_TO_CSS_PX));
    host.style.width = `${contentWidth}px`;
    sheet.style.width = '100%';
    sheet.style.maxWidth = '100%';
    sheet.style.boxSizing = 'border-box';
    sheet.style.margin = '0';
    sheet.style.boxShadow = 'none';
    sheet.style.padding =
      page.widthMm < 120 || (selector === '.dgyard-voucher-sheet' && setup.template === 'COMPACT')
        ? '6px'
        : '14px';
    await waitForFrame();
    const finalPage = getPageDimensions(setup, sheet.scrollHeight);
    return await createPdf(sheet, filename, finalPage, rootId);
  } finally {
    root.unmount();
    host.remove();
  }
}

export async function generateInvoicePrintPdf(
  invoice: PrintableInvoice,
  business?: InvoiceBusinessProfile | null,
): Promise<GeneratedPdfResult> {
  const profile = business || { name: 'Authorized Company' };
  const setup = getStoredSetup('dgyard_invoice_page_setup_v1', profile);

  const [{ InvoicePrintView }] = await Promise.all([
    import('@/components/invoice-print-view'),
  ]);
  const view = createElement(InvoicePrintView, {
    invoice,
    business: profile,
    onBack: () => undefined,
  });
  return renderComponentPdf(view, '.dgyard-bill-sheet', `Invoice-${invoice.invoiceNumber}`, setup);
}

export async function generateVoucherPrintPdf(
  voucher: PrintableVoucherPdfInput,
  business?: InvoiceBusinessProfile | null,
): Promise<GeneratedPdfResult> {
  const [{ VoucherPrintView }] = await Promise.all([
    import('@/components/voucher-print-view'),
  ]);
  const profile = business || { name: 'Authorized Company' };
  const setup = getStoredSetup('dgyard_voucher_page_setup_v1', profile);
  const printableVoucher: PrintableVoucherData = {
    ...voucher,
    docCategory:
      voucher.docCategory ||
      (/challan/i.test(voucher.docHeading) ? 'CHALLAN' : 'QUOTATION'),
    partyLabel: voucher.partyLabel || 'Party',
    items: voucher.items.map((item, index) => ({ ...item, id: item.id || String(index + 1) })),
  };
  const view = createElement(VoucherPrintView, {
    voucher: printableVoucher,
    business: profile,
    onClose: () => undefined,
  });
  return renderComponentPdf(
    view,
    '.dgyard-voucher-sheet',
    voucher.docNumber,
    setup,
  );
}

export async function generateLedgerPrintPdf(
  ledger: TallyLedgerData,
  business?: InvoiceBusinessProfile | null,
  fromDate?: string,
  toDate?: string,
  setup?: LedgerPageSetup,
): Promise<GeneratedPdfResult> {
  const defaultSetup: LedgerPageSetup = {
    preset: 'A4',
    customWidthMm: 210,
    customHeightMm: 297,
    orientation: 'portrait',
    margin: 'normal',
    showLogo: true,
  };
  let savedSetup = defaultSetup;
  try {
    const saved = localStorage.getItem('dgyard_ledger_page_setup_v1');
    if (saved) savedSetup = { ...defaultSetup, ...(JSON.parse(saved) as Partial<LedgerPageSetup>) };
  } catch {
    // Ignore invalid locally saved print settings and use the company defaults.
  }

  const effectiveSetup = setup || savedSetup;
  const dimensions = getPageDimensions(effectiveSetup);
  const frame = document.createElement('iframe');
  frame.title = 'Ledger PDF render';
  frame.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    `width:${dimensions.widthMm * MM_TO_CSS_PX}px`,
    'height:1000px',
    'border:0',
    'opacity:0',
    'pointer-events:none',
    'z-index:-1',
  ].join(';');
  document.body.appendChild(frame);

  try {
    const frameReady = new Promise<void>((resolve, reject) => {
      frame.onload = () => resolve();
      frame.onerror = () => reject(new Error('Could not load the ledger print layout.'));
    });
    frame.srcdoc = buildTallyLedgerPrintHtml(ledger, business, effectiveSetup);
    await frameReady;
    const sheet = frame.contentDocument?.querySelector<HTMLElement>('.sheet');
    if (!sheet) throw new Error('Could not render the ledger print layout for PDF sharing.');

    const page = getPageDimensions(effectiveSetup, sheet.scrollHeight);
    return await createPdf(sheet, `Ledger-${ledger.accountName}`, page);
  } finally {
    frame.remove();
  }
}
