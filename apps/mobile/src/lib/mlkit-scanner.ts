import { NativeModules } from 'react-native';
import BarcodeScanning from '@react-native-ml-kit/barcode-scanning';
import TextRecognition, {
  TextRecognitionScript,
  type TextLine,
} from '@react-native-ml-kit/text-recognition';
import {
  matchProductCandidate,
  matchSupplierCandidate,
  parseProductOcrText,
  parsePurchaseBillText,
  type ScannedProductExtraction,
  type ScannedPurchaseBillExtraction,
} from '@dgyard/shared';

export function hasNativeMlKit(): boolean {
  return Boolean(NativeModules.TextRecognition && NativeModules.BarcodeScanning);
}

function reconstructSortedOcrLines(lines: TextLine[], fallbackText: string): string {
  const positioned = lines.filter((l) => l.frame && l.text?.trim());
  if (positioned.length === 0) return fallbackText;

  positioned.sort(
    (a, b) => (a.frame!.top - b.frame!.top) || (a.frame!.left - b.frame!.left),
  );

  const groupedRows: Array<{ top: number; parts: TextLine[] }> = [];
  for (const line of positioned) {
    const top = line.frame!.top;
    const row = groupedRows.find((r) => Math.abs(r.top - top) <= 18);
    if (row) row.parts.push(line);
    else groupedRows.push({ top, parts: [line] });
  }

  return groupedRows
    .map((row) => {
      row.parts.sort((a, b) => a.frame!.left - b.frame!.left);
      return row.parts.map((p) => p.text.trim()).join('  ');
    })
    .join('\n');
}

export async function runOnDeviceMlKitScan(imageUri: string): Promise<{
  rawText: string;
  barcode: string | null;
}> {
  if (!hasNativeMlKit()) {
    throw new Error(
      'On-device Google ML Kit modules are only active in the native Android/iOS build (EAS/prebuild), not in stock Expo Go.',
    );
  }

  const [barcodes, ocrResult] = await Promise.all([
    BarcodeScanning.scan(imageUri).catch(() => []),
    TextRecognition.recognize(imageUri, TextRecognitionScript.LATIN),
  ]);

  const detectedBarcode = barcodes?.[0]?.value?.trim() || null;
  const allLines = (ocrResult.blocks ?? []).flatMap((b) => b.lines ?? []);
  const structuredText = reconstructSortedOcrLines(allLines, ocrResult.text || '');

  return {
    rawText: structuredText,
    barcode: detectedBarcode,
  };
}

export async function extractProductOnMobile<
  T extends { id: string; name: string; sku: string; barcode: string | null },
>(
  imageUri: string,
  existingProducts: T[],
): Promise<{
  extracted: ScannedProductExtraction;
  existingMatch: T | null;
}> {
  const { rawText, barcode } = await runOnDeviceMlKitScan(imageUri);
  const extracted = parseProductOcrText(rawText, barcode);
  const existingMatch = matchProductCandidate(extracted.name, extracted.barcode, existingProducts);
  return { extracted, existingMatch };
}

export async function extractPurchaseBillOnMobile<
  TSup extends { id: string; name: string; gstin: string | null; mobile?: string | null },
  TProd extends { id: string; name: string; sku: string; barcode: string | null },
>(
  imageUri: string,
  suppliers: TSup[],
  products: TProd[],
): Promise<{
  extracted: ScannedPurchaseBillExtraction;
  matchedSupplier: TSup | null;
  matchedItems: Array<
    ScannedPurchaseBillExtraction['items'][number] & { matchedProduct: TProd | null }
  >;
}> {
  const { rawText } = await runOnDeviceMlKitScan(imageUri);
  const extracted = parsePurchaseBillText(rawText);
  const matchedSupplier = matchSupplierCandidate(
    extracted.supplierName,
    extracted.supplierGstin,
    suppliers,
    extracted.supplierMobile,
  );
  const matchedItems = extracted.items.map((item) => ({
    ...item,
    matchedProduct: matchProductCandidate(item.productName, item.skuOrBarcode, products),
  }));
  return { extracted, matchedSupplier, matchedItems };
}
