import { BadRequestException, Injectable } from '@nestjs/common';
import {
  parseProductOcrText,
  parsePurchaseBillText,
  type ScannedProductExtraction,
  type ScannedPurchaseBillExtraction,
} from '@dgyard/shared';

@Injectable()
export class DocumentScannerService {
  /**
   * 100% local / on-device OCR & PDF text parsing — zero external AI APIs or keys required.
   */
  scanProductText(rawText: string, barcode?: string | null): ScannedProductExtraction {
    if (!rawText?.trim() && !barcode?.trim()) {
      throw new BadRequestException(
        'Provide OCR text or a scanned barcode from the on-device scanner.',
      );
    }
    return parseProductOcrText(rawText || '', barcode);
  }

  scanPurchaseBillText(rawText: string): ScannedPurchaseBillExtraction {
    if (!rawText?.trim()) {
      throw new BadRequestException(
        'Provide extracted bill text (from on-device OCR or PDF parser).',
      );
    }
    return parsePurchaseBillText(rawText);
  }
}
