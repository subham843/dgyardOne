'use client';

import React, { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import type { InvoiceBusinessProfile, InvoicePageSetup, PrintableInvoice } from './invoice-print';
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
  showLogo?: boolean;
  showHsn?: boolean;
  showFreeQty?: boolean;
  showGstSplit?: boolean;
  showTerms?: boolean;
  showSignature?: boolean;
  showDigitalSignature?: boolean;
  showStamp?: boolean;
  copyLabel?: string;
};

const MM_TO_CSS_PX = 96 / 25.4;

function getStoredSetup(
  key: string,
  business: InvoiceBusinessProfile | null | undefined,
  override?: Partial<InvoicePageSetup>,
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

  if (
    rawPageSize === 'A4' ||
    rawPageSize === 'A5' ||
    rawPageSize === 'LETTER' ||
    rawPageSize === 'THERMAL_80' ||
    rawPageSize === 'THERMAL_58'
  ) {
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
    // Ignore invalid locally saved print settings and use company defaults.
  }

  if (override) {
    Object.assign(setup, override, { showDigitalSignature: false });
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

  const thermal =
    preset === 'THERMAL_80' ||
    preset === 'THERMAL_58' ||
    (preset === 'CUSTOM' && widthMm < 120);
  const marginMm = thermal
    ? widthMm <= 60
      ? 2
      : 3
    : setup.margin === 'compact'
      ? 6
      : setup.margin === 'wide'
        ? 18
        : 12;

  if (thermal && contentHeightPx > 0) {
    heightMm = Math.max(80, contentHeightPx / MM_TO_CSS_PX + marginMm * 2);
  }

  return { widthMm, heightMm, marginMm, thermal };
}

function makePdf(doc: jsPDF, name: string): GeneratedPdfResult {
  const safeName = name
    .replace(/[^a-z0-9._-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  const filename = `${safeName || 'Document'}.pdf`;
  const blob = doc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });
  const dataUri = doc.output('datauristring');
  const base64 = dataUri.includes('base64,') ? dataUri.split('base64,')[1] : '';
  return { blob, file, base64, filename };
}

function waitForFrame(): Promise<void> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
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

interface BreakRange {
  top: number;
  bottom: number;
}

function collectAvoidBreakRanges(source: HTMLElement): BreakRange[] {
  const rootRect = source.getBoundingClientRect();
  const candidates = source.querySelectorAll<HTMLElement>(
    'tbody tr, thead tr, .dgyard-print-block, tr',
  );
  const ranges: BreakRange[] = [];
  candidates.forEach((el) => {
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) return;
    ranges.push({
      top: Math.max(0, rect.top - rootRect.top),
      bottom: Math.max(0, rect.bottom - rootRect.top),
    });
  });
  return ranges;
}

function computePageSlicesCss(
  totalHeightPx: number,
  pageHeightPx: number,
  avoidRanges: BreakRange[],
): Array<{ startPx: number; endPx: number }> {
  const slices: Array<{ startPx: number; endPx: number }> = [];
  if (totalHeightPx <= 0 || pageHeightPx <= 0) return [{ startPx: 0, endPx: Math.max(1, totalHeightPx) }];

  let cursor = 0;
  let guard = 0;
  while (cursor < totalHeightPx - 1 && guard < 100) {
    guard += 1;
    let targetEnd = Math.min(totalHeightPx, cursor + pageHeightPx);

    if (targetEnd < totalHeightPx - 2) {
      let adjusted = targetEnd;
      for (const range of avoidRanges) {
        const blockHeight = range.bottom - range.top;
        if (
          blockHeight > 0 &&
          blockHeight < pageHeightPx * 0.85 &&
          range.top > cursor + 16 &&
          range.top < adjusted &&
          range.bottom > adjusted
        ) {
          adjusted = Math.min(adjusted, Math.floor(range.top) - 2);
        }
      }
      if (adjusted > cursor + pageHeightPx * 0.25) {
        targetEnd = adjusted;
      }
    }

    slices.push({ startPx: cursor, endPx: Math.max(cursor + 1, targetEnd) });
    cursor = targetEnd;
  }

  return slices;
}

async function collectDocumentCssText(doc: Document): Promise<string> {
  const chunks: string[] = [];
  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      const rules = sheet.cssRules;
      if (rules) {
        for (const rule of Array.from(rules)) {
          chunks.push(rule.cssText);
        }
        continue;
      }
    } catch {
      // Cross-origin or protected sheet; try same-origin fetch below if href is set
    }
    if (sheet.href) {
      try {
        const res = await fetch(sheet.href);
        if (res.ok) {
          chunks.push(await res.text());
        }
      } catch {
        // Ignore unreadable external stylesheets
      }
    }
  }
  return chunks.join('\n');
}

function captureLiveImageSizes(source: HTMLElement): Array<{ width: number; height: number }> {
  return Array.from(source.querySelectorAll('img')).map((img) => {
    const rect = img.getBoundingClientRect();
    return {
      width: Math.round(rect.width * 100) / 100,
      height: Math.round(rect.height * 100) / 100,
    };
  });
}

async function createPdfFromElement(
  source: HTMLElement,
  filename: string,
  page: { widthMm: number; heightMm: number; marginMm: number; thermal: boolean },
  windowWidthPx: number,
  renderRootId?: string,
): Promise<GeneratedPdfResult> {
  await (document.fonts?.ready ?? Promise.resolve());
  await waitForImages(source);
  await waitForFrame();

  const sourceRect = source.getBoundingClientRect();
  const sourceWidthCss = Math.max(1, sourceRect.width || source.clientWidth || 720);
  const sourceHeightCss = Math.max(1, source.scrollHeight || sourceRect.height);
  const avoidRanges = collectAvoidBreakRanges(source);
  const contentWidthMm = Math.max(20, page.widthMm - page.marginMm * 2);
  const [inlinedCss, liveImageSizes] = await Promise.all([
    collectDocumentCssText(source.ownerDocument),
    Promise.resolve(captureLiveImageSizes(source)),
  ]);

  const canvas = await html2canvas(source, {
    backgroundColor: '#ffffff',
    scale: page.thermal ? 3 : 2.25,
    useCORS: true,
    allowTaint: true,
    logging: false,
    width: Math.ceil(sourceWidthCss),
    height: Math.ceil(sourceHeightCss) + 2,
    windowWidth: Math.max(windowWidthPx, Math.ceil(sourceWidthCss)),
    x: 0,
    y: 0,
    scrollX: 0,
    scrollY: 0,
    onclone: (clonedDoc, clonedElement) => {
      clonedDoc.documentElement.classList.remove('dgyard-desktop-mode');
      clonedDoc.documentElement.style.height = 'auto';
      clonedDoc.documentElement.style.overflow = 'visible';
      clonedDoc.documentElement.style.background = '#ffffff';
      if (clonedDoc.body) {
        clonedDoc.body.style.height = 'auto';
        clonedDoc.body.style.overflow = 'visible';
        clonedDoc.body.style.margin = '0';
        clonedDoc.body.style.padding = '0';
        clonedDoc.body.style.opacity = '1';
        clonedDoc.body.style.background = '#ffffff';
        clonedDoc.body.style.backgroundImage = 'none';
        clonedDoc.body.style.fontFamily = "'Segoe UI', Arial, Helvetica, sans-serif";
      }

      if (inlinedCss.trim()) {
        Array.from(clonedDoc.querySelectorAll('link[rel="stylesheet"]')).forEach((linkEl) =>
          linkEl.remove(),
        );
        const styleEl = clonedDoc.createElement('style');
        styleEl.id = 'dgyard-pdf-inlined-css';
        styleEl.textContent = `${inlinedCss}
          .dgyard-bill-sheet, .dgyard-voucher-sheet, .dgyard-bill-sheet *:not(.font-mono), .dgyard-voucher-sheet *:not(.font-mono) {
            font-family: 'Segoe UI', Arial, Helvetica, sans-serif !important;
            font-variant-numeric: normal !important;
            letter-spacing: 0 !important;
            word-spacing: normal !important;
          }`;
        clonedDoc.head?.appendChild(styleEl);
      }

      if (renderRootId) {
        if (clonedDoc.body) {
          Array.from(clonedDoc.body.children).forEach((child) => {
            if (child.id !== renderRootId) {
              (child as HTMLElement).style.display = 'none';
            }
          });
        }
        const root = clonedDoc.getElementById(renderRootId);
        if (root) {
          root.style.position = 'static';
          root.style.left = '0';
          root.style.top = '0';
          root.style.opacity = '1';
          root.style.visibility = 'visible';
          root.style.zIndex = '1';
          root.style.margin = '0';
        }
      }

      const clonedImgs = Array.from(clonedElement.querySelectorAll('img'));
      clonedImgs.forEach((img, idx) => {
        const dims = liveImageSizes[idx];
        if (dims && dims.width > 0 && dims.height > 0) {
          img.style.width = `${dims.width}px`;
          img.style.height = `${dims.height}px`;
          img.style.maxWidth = `${dims.width}px`;
          img.style.maxHeight = `${dims.height}px`;
          img.style.objectFit = 'contain';
        }
      });
    },
  });

  if (page.thermal) {
    const imgHeightMm = (canvas.height / canvas.width) * contentWidthMm;
    const finalHeightMm = Math.max(80, Math.ceil((imgHeightMm + page.marginMm * 2) * 10) / 10);
    const doc = new jsPDF({
      unit: 'mm',
      format: [page.widthMm, finalHeightMm],
      orientation: 'portrait',
      compress: true,
    });
    const imgData = canvas.toDataURL('image/png');
    doc.addImage(
      imgData,
      'PNG',
      page.marginMm,
      page.marginMm,
      contentWidthMm,
      imgHeightMm,
      undefined,
      'FAST',
    );
    return makePdf(doc, filename);
  }

  const contentHeightMm = Math.max(20, page.heightMm - page.marginMm * 2);
  const printableHeightCssPx = sourceWidthCss * (contentHeightMm / contentWidthMm);
  const slices = computePageSlicesCss(sourceHeightCss, printableHeightCssPx, avoidRanges);
  const cssToCanvasScale = canvas.height / sourceHeightCss;

  const doc = new jsPDF({
    unit: 'mm',
    format: [page.widthMm, page.heightMm],
    orientation: page.widthMm > page.heightMm ? 'landscape' : 'portrait',
    compress: true,
  });

  const sliceCanvas = document.createElement('canvas');
  const sliceCtx = sliceCanvas.getContext('2d');

  slices.forEach((slice, index) => {
    if (index > 0) doc.addPage([page.widthMm, page.heightMm], page.widthMm > page.heightMm ? 'landscape' : 'portrait');
    const srcY = Math.max(0, Math.floor(slice.startPx * cssToCanvasScale));
    const srcEnd = Math.min(canvas.height, Math.ceil(slice.endPx * cssToCanvasScale));
    const srcH = Math.max(1, srcEnd - srcY);

    sliceCanvas.width = canvas.width;
    sliceCanvas.height = srcH;
    if (sliceCtx) {
      sliceCtx.fillStyle = '#ffffff';
      sliceCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      sliceCtx.drawImage(canvas, 0, srcY, canvas.width, srcH, 0, 0, canvas.width, srcH);
    }

    const sliceDataUrl = sliceCanvas.toDataURL('image/png');
    const sliceHeightMm = (srcH / canvas.width) * contentWidthMm;
    doc.addImage(
      sliceDataUrl,
      'PNG',
      page.marginMm,
      page.marginMm,
      contentWidthMm,
      sliceHeightMm,
      undefined,
      'FAST',
    );
  });

  return makePdf(doc, filename);
}

async function renderComponentPdf(
  component: React.ReactElement,
  selector: string,
  filename: string,
  pageSetup: PageSetup,
): Promise<GeneratedPdfResult> {
  const rootId = `dgyard-pdf-root-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const setup = { ...pageSetup };
  const page = getPageDimensions(setup, 0);
  const contentWidthMm = page.widthMm - page.marginMm * 2;
  const contentWidthPx = Math.max(180, Math.round(contentWidthMm * MM_TO_CSS_PX));
  // Keep Tailwind sm: (>= 640px) responsive multi-column print grids intact with comfortable column spacing.
  const renderWidthPx = page.thermal ? contentWidthPx : Math.max(760, contentWidthPx);
  const windowWidthPx = page.thermal ? renderWidthPx : Math.max(1024, renderWidthPx);

  const host = document.createElement('div');
  host.id = rootId;
  host.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    `width:${renderWidthPx}px`,
    'background:#ffffff',
    'color:#0f172a',
    'opacity:0',
    'pointer-events:none',
    'z-index:-1',
    'overflow:visible',
  ].join(';');
  document.body.appendChild(host);

  const root = createRoot(host);
  try {
    root.render(component);
    await waitForFrame();
    await waitForFrame();
    const sheet = host.querySelector<HTMLElement>(selector);
    if (!sheet) throw new Error('Could not render the print layout for PDF sharing.');

    const toolbar = host.querySelector<HTMLElement>('.print\\:hidden');
    if (toolbar) toolbar.style.display = 'none';

    sheet.style.width = `${renderWidthPx}px`;
    sheet.style.maxWidth = `${renderWidthPx}px`;
    sheet.style.boxSizing = 'border-box';
    sheet.style.overflow = 'visible';
    sheet.style.margin = '0';
    sheet.style.boxShadow = 'none';
    sheet.style.borderRadius = '0';
    if (page.thermal) {
      sheet.style.padding = '4px';
    } else {
      sheet.style.border = 'none';
      sheet.style.padding = '0 0 2px 0';
    }

    await waitForFrame();
    const finalPage = getPageDimensions(setup, sheet.scrollHeight);
    return await createPdfFromElement(sheet, filename, finalPage, windowWidthPx, rootId);
  } finally {
    root.unmount();
    host.remove();
  }
}

export async function generateInvoicePrintPdf(
  invoice: PrintableInvoice,
  business?: InvoiceBusinessProfile | null,
  setupOverride?: Partial<InvoicePageSetup>,
): Promise<GeneratedPdfResult> {
  const profile = business || { name: 'Authorized Company' };
  const setup = getStoredSetup('dgyard_invoice_page_setup_v1', profile, setupOverride);

  const [{ InvoicePrintView }] = await Promise.all([
    import('@/components/invoice-print-view'),
  ]);
  const view = createElement(InvoicePrintView, {
    invoice,
    business: profile,
    initialSetup: setup as Partial<InvoicePageSetup>,
    disableStorageSync: true,
    onBack: () => undefined,
  });
  return renderComponentPdf(view, '.dgyard-bill-sheet', `Invoice-${invoice.invoiceNumber}`, setup);
}

export async function generateVoucherPrintPdf(
  voucher: PrintableVoucherPdfInput,
  business?: InvoiceBusinessProfile | null,
  setupOverride?: Partial<InvoicePageSetup>,
): Promise<GeneratedPdfResult> {
  const [{ VoucherPrintView }] = await Promise.all([
    import('@/components/voucher-print-view'),
  ]);
  const profile = business || { name: 'Authorized Company' };
  const setup = getStoredSetup('dgyard_voucher_page_setup_v1', profile, setupOverride);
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
    initialSetup: setup as Partial<InvoicePageSetup>,
    disableStorageSync: true,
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
  const frameWidthPx = Math.max(720, Math.round((dimensions.widthMm - dimensions.marginMm * 2) * MM_TO_CSS_PX));
  const frame = document.createElement('iframe');
  frame.title = 'Ledger PDF render';
  frame.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    `width:${frameWidthPx}px`,
    'height:1200px',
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

    sheet.style.margin = '0';
    sheet.style.boxShadow = 'none';
    const page = getPageDimensions(effectiveSetup, sheet.scrollHeight);
    return await createPdfFromElement(sheet, `Ledger-${ledger.accountName}`, page, frameWidthPx);
  } finally {
    frame.remove();
  }
}
