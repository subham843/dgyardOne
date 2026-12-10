export const INDUSTRY_PROFILES = [
  'GENERAL_TRADING',
  'PHARMA_COSMETIC',
  'APPAREL_FOOTWEAR',
  'ELECTRONICS_MOBILE',
  'FMCG_GROCERY',
  'MANUFACTURING_INDUSTRIAL',
  'SERVICES_AGENCY',
] as const;

export type IndustryProfileCode = (typeof INDUSTRY_PROFILES)[number];

export interface IndustryFeatureFlags {
  industryType: IndustryProfileCode;
  enableBatchNumber: boolean;
  enableMfgDate: boolean;
  enableExpiryDate: boolean;
  enableVariantMatrix: boolean;
  enableSerialTracking: boolean;
  enableMultiUom: boolean;
  enableBomProduction: boolean;
}

export interface IndustryPresetMeta {
  code: IndustryProfileCode;
  label: string;
  shortLabel: string;
  description: string;
  flags: Omit<IndustryFeatureFlags, 'industryType'>;
}

export const INDUSTRY_PRESETS: Record<IndustryProfileCode, IndustryPresetMeta> = {
  GENERAL_TRADING: {
    code: 'GENERAL_TRADING',
    label: 'General Wholesale, Retail & Trading',
    shortLabel: 'General Trading',
    description: 'Clean SKU, Barcode, HSN/GST & Multi-Unit billing for hardware, stationery, kirana & general stores.',
    flags: {
      enableBatchNumber: false,
      enableMfgDate: false,
      enableExpiryDate: false,
      enableVariantMatrix: false,
      enableSerialTracking: false,
      enableMultiUom: true,
      enableBomProduction: false,
    },
  },
  PHARMA_COSMETIC: {
    code: 'PHARMA_COSMETIC',
    label: 'Pharmacy, Medical & Cosmetics',
    shortLabel: 'Pharma & Beauty',
    description: 'Enables Batch No., Mfg/Expiry Date & FEFO stock allocation. Hides garment sizes and IMEI/serial fields.',
    flags: {
      enableBatchNumber: true,
      enableMfgDate: true,
      enableExpiryDate: true,
      enableVariantMatrix: false,
      enableSerialTracking: false,
      enableMultiUom: true,
      enableBomProduction: false,
    },
  },
  APPAREL_FOOTWEAR: {
    code: 'APPAREL_FOOTWEAR',
    label: 'Apparel, Garments & Footwear',
    shortLabel: 'Garments & Shoes',
    description: 'Enables Size, Color & Style variants. Hides medicine batch numbers, expiry dates and IMEI fields.',
    flags: {
      enableBatchNumber: false,
      enableMfgDate: false,
      enableExpiryDate: false,
      enableVariantMatrix: true,
      enableSerialTracking: false,
      enableMultiUom: false,
      enableBomProduction: false,
    },
  },
  ELECTRONICS_MOBILE: {
    code: 'ELECTRONICS_MOBILE',
    label: 'Electronics, Mobiles & Appliances',
    shortLabel: 'Electronics & IT',
    description: 'Enables IMEI / Serial No. & Warranty tracking. Hides batch expiry and garment size fields.',
    flags: {
      enableBatchNumber: false,
      enableMfgDate: false,
      enableExpiryDate: false,
      enableVariantMatrix: false,
      enableSerialTracking: true,
      enableMultiUom: false,
      enableBomProduction: false,
    },
  },
  FMCG_GROCERY: {
    code: 'FMCG_GROCERY',
    label: 'FMCG, Food & Beverage Distribution',
    shortLabel: 'FMCG & Foods',
    description: 'Enables Batch, Expiry Date & Box-to-Piece Multi-Unit conversion without electronics or apparel clutter.',
    flags: {
      enableBatchNumber: true,
      enableMfgDate: false,
      enableExpiryDate: true,
      enableVariantMatrix: false,
      enableSerialTracking: false,
      enableMultiUom: true,
      enableBomProduction: false,
    },
  },
  MANUFACTURING_INDUSTRIAL: {
    code: 'MANUFACTURING_INDUSTRIAL',
    label: 'Manufacturing, Repacking & Industrial',
    shortLabel: 'Manufacturing',
    description: 'Enables Bill of Materials (BOM) raw-to-finished production, Multi-Unit & Batch tracking.',
    flags: {
      enableBatchNumber: true,
      enableMfgDate: true,
      enableExpiryDate: false,
      enableVariantMatrix: false,
      enableSerialTracking: false,
      enableMultiUom: true,
      enableBomProduction: true,
    },
  },
  SERVICES_AGENCY: {
    code: 'SERVICES_AGENCY',
    label: 'Services, Consultants & Agencies',
    shortLabel: 'Services',
    description: 'Clean service invoicing, Quotations, Expenses & GST compliance with zero physical batch/variant noise.',
    flags: {
      enableBatchNumber: false,
      enableMfgDate: false,
      enableExpiryDate: false,
      enableVariantMatrix: false,
      enableSerialTracking: false,
      enableMultiUom: false,
      enableBomProduction: false,
    },
  },
};

export function resolveIndustryFlags(
  prefs?: Partial<IndustryFeatureFlags> | null,
): IndustryFeatureFlags {
  const code = (prefs?.industryType && INDUSTRY_PRESETS[prefs.industryType]
    ? prefs.industryType
    : 'GENERAL_TRADING') as IndustryProfileCode;
  const preset = INDUSTRY_PRESETS[code].flags;
  return {
    industryType: code,
    enableBatchNumber: prefs?.enableBatchNumber ?? preset.enableBatchNumber,
    enableMfgDate: prefs?.enableMfgDate ?? preset.enableMfgDate,
    enableExpiryDate: prefs?.enableExpiryDate ?? preset.enableExpiryDate,
    enableVariantMatrix: prefs?.enableVariantMatrix ?? preset.enableVariantMatrix,
    enableSerialTracking: prefs?.enableSerialTracking ?? preset.enableSerialTracking,
    enableMultiUom: prefs?.enableMultiUom ?? preset.enableMultiUom,
    enableBomProduction: prefs?.enableBomProduction ?? preset.enableBomProduction,
  };
}

export function buildUpiPaymentUri(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  reference: string;
  note?: string;
}): string {
  const cleanId = params.upiId.trim();
  const qs = new URLSearchParams({
    pa: cleanId,
    pn: params.payeeName.trim().slice(0, 60),
    am: Math.max(0, Number(params.amount || 0)).toFixed(2),
    cu: 'INR',
    tr: params.reference.trim().slice(0, 35),
    tn: (params.note || `Invoice ${params.reference}`).trim().slice(0, 50),
  });
  return `upi://pay?${qs.toString()}`;
}
