'use client';

import {
  findBestNameMatch,
  matchProductCandidate,
  matchSupplierCandidate,
  parseProductOcrText,
  parsePurchaseBillText,
  type ScannedPurchaseBillItem,
} from '@dgyard/shared';
import { apiFetch } from './api-client';
import { withBasePath } from './base-path';

export interface ScannedProductFields {
  name: string;
  skuSuggestion: string;
  barcode: string | null;
  brandName: string | null;
  companyName: string | null;
  categoryName: string | null;
  hsnCode: string | null;
  mrp: number | null;
  taxPercent: number | null;
  packSize?: string | null;
  rawText?: string;
}

export interface ProductScanResult {
  extracted: ScannedProductFields;
  matchedIds: {
    companyId: string | null;
    brandId: string | null;
    categoryId: string | null;
  };
  existingProduct?: {
    id: string;
    name: string;
    sku: string;
    barcode: string | null;
    mrp: number;
    sellingPrice: number;
    taxPercent: number;
  } | null;
}

export interface ScannedBillReviewItem extends ScannedPurchaseBillItem {
  matchedProductId: string | null;
  matchedProductName?: string | null;
  suggestedNewProduct: boolean;
  suggestedSku: string;
}

export interface BillScanResult {
  supplierName: string | null;
  supplierGstin: string | null;
  supplierMobile: string | null;
  matchedSupplierId: string | null;
  matchedSupplierName: string | null;
  suggestedNewSupplier: boolean;
  supplierInvoiceNumber: string | null;
  purchaseDate: string | null;
  duplicateBillWarning: string | null;
  usedOcr: boolean;
  rawText: string;
  items: ScannedBillReviewItem[];
}

interface NativeBarcodeResult {
  rawValue?: string;
}

interface NativeBarcodeDetectorCtor {
  new (opts?: { formats?: string[] }): {
    detect: (source: ImageBitmapSource) => Promise<NativeBarcodeResult[]>;
  };
}

const SUPPORTED_BARCODE_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'itf',
  'qr_code',
];

export async function detectBarcodeFromCanvasOrVideo(
  source: HTMLCanvasElement | HTMLVideoElement | HTMLImageElement,
): Promise<string | null> {
  if (typeof window === 'undefined') return null;

  const DetectorCtor = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor })
    .BarcodeDetector;
  if (DetectorCtor) {
    try {
      const detector = new DetectorCtor({ formats: SUPPORTED_BARCODE_FORMATS });
      const results = await detector.detect(source);
      const val = results?.[0]?.rawValue?.trim();
      if (val) return val;
    } catch {
      // Fallback cleanly to ZXing below
    }
  }

  try {
    const { BrowserMultiFormatReader } = await import('@zxing/browser');
    const reader = new BrowserMultiFormatReader();
    if (source instanceof HTMLCanvasElement) {
      const result = reader.decodeFromCanvas(source);
      return result?.getText()?.trim() || null;
    }
    if (source instanceof HTMLImageElement) {
      const result = await reader.decodeFromImageElement(source);
      return result?.getText()?.trim() || null;
    }
  } catch {
    // NotFoundException when no barcode is in frame — expected during live preview polling
  }
  return null;
}

export async function detectBarcodeFromFile(file: File): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (isPdf) return null;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image'));
      el.src = objectUrl;
    });
    return await detectBarcodeFromCanvasOrVideo(img);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function runLocalTesseractOcr(
  source: File | HTMLCanvasElement,
  onStatus?: (msg: string) => void,
): Promise<string> {
  onStatus?.('Running on-device Tesseract OCR...');
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        onStatus?.(`Local OCR: ${Math.round(m.progress * 100)}%`);
      }
    },
  });
  try {
    const { data } = await worker.recognize(source);
    return data?.text || '';
  } finally {
    await worker.terminate();
  }
}

export async function extractLocalPdfText(
  file: File,
  onStatus?: (msg: string) => void,
): Promise<{ text: string; usedOcr: boolean; pageCount: number }> {
  onStatus?.('Reading PDF locally with PDF.js...');
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = withBasePath('/pdf.worker.min.mjs');

  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  const pageTexts: string[] = [];
  for (let p = 1; p <= pdf.numPages; p += 1) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();

    type PositionedStr = { x: number; y: number; width: number; str: string };
    const items: PositionedStr[] = [];
    for (const rawItem of content.items) {
      if ('str' in rawItem && typeof rawItem.str === 'string' && rawItem.str.trim()) {
        const str = rawItem.str.trim();
        const transform = Array.isArray(rawItem.transform) ? rawItem.transform : [1, 0, 0, 1, 0, 0];
        const rawWidth =
          'width' in rawItem && typeof rawItem.width === 'number' && rawItem.width > 0
            ? rawItem.width
            : str.length * 4.5;
        items.push({
          x: Number(transform[4] || 0),
          y: Number(transform[5] || 0),
          width: rawWidth,
          str,
        });
      }
    }

    // Group items by horizontal row (Y tolerance 4pt) and preserve table column spacing
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const rows: Array<{ y: number; parts: PositionedStr[] }> = [];
    for (const item of items) {
      const existingRow = rows.find((r) => Math.abs(r.y - item.y) <= 4);
      if (existingRow) {
        existingRow.parts.push(item);
      } else {
        rows.push({ y: item.y, parts: [item] });
      }
    }

    const lines = rows.map((row) => {
      row.parts.sort((a, b) => a.x - b.x);
      let line = '';
      let prevEndX = -1;
      for (let i = 0; i < row.parts.length; i += 1) {
        const part = row.parts[i];
        if (prevEndX >= 0) {
          const gap = part.x - prevEndX;
          const prevStr = row.parts[i - 1]?.str.trim() || '';
          const afterSerialCell = i === 1 && /^#?\d{1,3}[.)]?$/.test(prevStr);
          const colThreshold = afterSerialCell ? 4 : 11;
          line += gap > colThreshold ? '  ' : ' ';
        }
        line += part.str;
        prevEndX = part.x + part.width;
      }
      return line.trim();
    });

    pageTexts.push(lines.filter(Boolean).join('\n'));
  }

  const combinedText = pageTexts.join('\n').trim();
  const meaningfulChars = combinedText.replace(/\s+/g, '').length;

  // Scanned image-only PDF -> render pages onto canvas and run Tesseract OCR locally
  if (meaningfulChars < 40) {
    onStatus?.('Scanned PDF detected — running local Tesseract OCR...');
    const ocrPages: string[] = [];
    const maxPages = Math.min(pdf.numPages, 5);
    for (let p = 1; p <= maxPages; p += 1) {
      onStatus?.(`OCR scanning PDF page ${p}/${maxPages}...`);
      const page = await pdf.getPage(p);
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      await page.render({ canvasContext: ctx, viewport }).promise;
      const pageOcr = await runLocalTesseractOcr(canvas, onStatus);
      ocrPages.push(pageOcr);
    }
    return {
      text: ocrPages.join('\n').trim(),
      usedOcr: true,
      pageCount: pdf.numPages,
    };
  }

  return { text: combinedText, usedOcr: false, pageCount: pdf.numPages };
}

export async function scanProductLocally(
  file: File,
  masters?: {
    products?: Array<{
      id: string;
      name: string;
      sku: string;
      barcode: string | null;
      mrp?: number;
      sellingPrice?: number;
      taxPercent?: number;
    }>;
    companies?: Array<{ id: string; name: string }>;
    brands?: Array<{ id: string; name: string }>;
    categories?: Array<{ id: string; name: string }>;
  },
  onStatus?: (msg: string) => void,
): Promise<ProductScanResult> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  let rawText = '';
  let barcode: string | null = null;

  if (isPdf) {
    if (file.size > 15 * 1024 * 1024) {
      throw new Error('PDF file must be 15 MB or smaller.');
    }
    const pdfRes = await extractLocalPdfText(file, onStatus);
    rawText = pdfRes.text;
  } else {
    onStatus?.('Scanning barcode locally...');
    barcode = await detectBarcodeFromFile(file);
    rawText = await runLocalTesseractOcr(file, onStatus);
  }

  const localParsed = parseProductOcrText(rawText, barcode);
  if (!localParsed.name && !localParsed.barcode) {
    throw new Error(
      'Could not read text or barcode from the image/PDF. Try better lighting or clearer focus.',
    );
  }

  try {
    onStatus?.('Matching against ERP Product Master...');
    return await apiFetch<ProductScanResult>('/masters/products/scan-image', {
      method: 'POST',
      body: JSON.stringify({
        rawText: localParsed.rawText || rawText,
        barcode: localParsed.barcode ?? undefined,
      }),
    });
  } catch {
    // Offline fallback using cached master lists
    const matchedProd = masters?.products
      ? matchProductCandidate(localParsed.name, localParsed.barcode, masters.products)
      : null;
    return {
      extracted: localParsed,
      matchedIds: {
        companyId: masters?.companies
          ? (findBestNameMatch(localParsed.companyName, masters.companies)?.id ?? null)
          : null,
        brandId: masters?.brands
          ? (findBestNameMatch(localParsed.brandName, masters.brands)?.id ?? null)
          : null,
        categoryId: masters?.categories
          ? (findBestNameMatch(localParsed.categoryName, masters.categories)?.id ?? null)
          : null,
      },
      existingProduct: matchedProd
        ? {
            id: matchedProd.id,
            name: matchedProd.name,
            sku: matchedProd.sku,
            barcode: matchedProd.barcode,
            mrp: matchedProd.mrp ?? 0,
            sellingPrice: matchedProd.sellingPrice ?? 0,
            taxPercent: matchedProd.taxPercent ?? 18,
          }
        : null,
    };
  }
}

export async function lookupBarcodeLocally(
  barcode: string,
  products?: Array<{
    id: string;
    name: string;
    sku: string;
    barcode: string | null;
    mrp?: number;
    sellingPrice?: number;
    taxPercent?: number;
  }>,
): Promise<ProductScanResult> {
  const cleanCode = barcode.trim();
  try {
    return await apiFetch<ProductScanResult>('/masters/products/scan-image', {
      method: 'POST',
      body: JSON.stringify({ barcode: cleanCode }),
    });
  } catch {
    const localParsed = parseProductOcrText('', cleanCode);
    const matchedProd = products ? matchProductCandidate(null, cleanCode, products) : null;
    return {
      extracted: localParsed,
      matchedIds: { companyId: null, brandId: null, categoryId: null },
      existingProduct: matchedProd
        ? {
            id: matchedProd.id,
            name: matchedProd.name,
            sku: matchedProd.sku,
            barcode: matchedProd.barcode,
            mrp: matchedProd.mrp ?? 0,
            sellingPrice: matchedProd.sellingPrice ?? 0,
            taxPercent: matchedProd.taxPercent ?? 18,
          }
        : null,
    };
  }
}

export async function scanPurchaseBillLocally(
  file: File,
  masters?: {
    suppliers?: Array<{ id: string; name: string; gstin?: string | null; mobile?: string | null }>;
    products?: Array<{ id: string; name: string; sku: string; barcode?: string | null }>;
  },
  onStatus?: (msg: string) => void,
): Promise<BillScanResult> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  let rawText = '';
  let usedOcr = false;

  if (isPdf) {
    if (file.size > 15 * 1024 * 1024) {
      throw new Error('PDF file must be 15 MB or smaller.');
    }
    const pdfRes = await extractLocalPdfText(file, onStatus);
    rawText = pdfRes.text;
    usedOcr = pdfRes.usedOcr;
  } else {
    usedOcr = true;
    rawText = await runLocalTesseractOcr(file, onStatus);
  }

  if (!rawText.trim()) {
    throw new Error('No readable text found in bill photo/PDF. Try a sharper photo.');
  }

  try {
    onStatus?.('Matching Supplier & Products against ERP Masters...');
    const apiRes = await apiFetch<Omit<BillScanResult, 'usedOcr' | 'rawText'>>(
      '/purchases/scan-bill',
      {
        method: 'POST',
        body: JSON.stringify({ rawText }),
      },
    );
    return { ...apiRes, usedOcr, rawText };
  } catch {
    // Offline fallback using client-side local matching
    const extracted = parsePurchaseBillText(rawText);
    const matchedSup = masters?.suppliers
      ? matchSupplierCandidate(
          extracted.supplierName,
          extracted.supplierGstin,
          masters.suppliers.map((s) => ({ ...s, gstin: s.gstin ?? null })),
          extracted.supplierMobile,
        )
      : null;

    const productCandidates = (masters?.products ?? []).map((p) => ({
      ...p,
      barcode: p.barcode ?? null,
    }));

    return {
      supplierName: extracted.supplierName,
      supplierGstin: extracted.supplierGstin,
      supplierMobile: extracted.supplierMobile ?? null,
      matchedSupplierId: matchedSup?.id ?? null,
      matchedSupplierName: matchedSup?.name ?? null,
      suggestedNewSupplier: !matchedSup && Boolean(extracted.supplierName?.trim()),
      supplierInvoiceNumber: extracted.supplierInvoiceNumber,
      purchaseDate: extracted.purchaseDate,
      duplicateBillWarning: null,
      usedOcr,
      rawText,
      items: extracted.items.map((it) => {
        const matchedProd =
          productCandidates.length > 0
            ? matchProductCandidate(it.productName, it.skuOrBarcode, productCandidates)
            : null;
        return {
          ...it,
          matchedProductId: matchedProd?.id ?? null,
          matchedProductName: matchedProd?.name ?? null,
          suggestedNewProduct: !matchedProd && Boolean(it.productName?.trim()),
          suggestedSku: `${it.productName.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8) || 'ITEM'}-101`,
        };
      }),
    };
  }
}
