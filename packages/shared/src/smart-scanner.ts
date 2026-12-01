export interface ScannedProductExtraction {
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

export interface ScannedPurchaseBillItem {
  productName: string;
  skuOrBarcode: string | null;
  hsnCode: string | null;
  batchNumber: string | null;
  manufacturingDate: string | null;
  expiryDate: string | null;
  quantity: number;
  purchaseRate: number;
  mrp?: number | null;
  discountPercent: number;
  taxPercent: number;
}

export interface ScannedPurchaseBillExtraction {
  supplierName: string | null;
  supplierGstin: string | null;
  supplierMobile?: string | null;
  supplierAddress?: string | null;
  supplierCity?: string | null;
  supplierState?: string | null;
  supplierPinCode?: string | null;
  supplierInvoiceNumber: string | null;
  purchaseDate: string | null;
  items: ScannedPurchaseBillItem[];
}

const KNOWN_BRAND_TO_COMPANY: Array<{ brand: string; company: string }> = [
  { brand: 'Lakme', company: 'Hindustan Unilever' },
  { brand: 'Ponds', company: 'Hindustan Unilever' },
  { brand: "Pond's", company: 'Hindustan Unilever' },
  { brand: 'Dove', company: 'Hindustan Unilever' },
  { brand: 'Vaseline', company: 'Hindustan Unilever' },
  { brand: 'TRESemme', company: 'Hindustan Unilever' },
  { brand: 'Simple', company: 'Hindustan Unilever' },
  { brand: 'Loreal', company: "L'Oreal India" },
  { brand: "L'Oreal", company: "L'Oreal India" },
  { brand: 'Garnier', company: "L'Oreal India" },
  { brand: 'Maybelline', company: "L'Oreal India" },
  { brand: 'Himalaya', company: 'Himalaya Wellness' },
  { brand: 'Nivea', company: 'Beiersdorf India' },
  { brand: 'Lotus', company: 'Lotus Herbals' },
  { brand: 'Mamaearth', company: 'Honasa Consumer' },
  { brand: 'Derma Co', company: 'Honasa Consumer' },
  { brand: 'Plum', company: 'Pureplay Skin Sciences' },
  { brand: 'Biotique', company: 'Biotique' },
  { brand: 'Minimalist', company: 'Minimalist' },
  { brand: 'Sugar', company: 'SUGAR Cosmetics' },
  { brand: 'VLCC', company: 'VLCC' },
  { brand: 'Cetaphil', company: 'Galderma' },
  { brand: 'Neutrogena', company: 'Kenvue' },
  { brand: 'Colorbar', company: 'Colorbar Cosmetics' },
  { brand: 'Faces Canada', company: 'Faces Canada' },
  { brand: 'Swiss Beauty', company: 'Swiss Beauty' },
  { brand: 'Blue Heaven', company: 'Blue Heaven' },
  { brand: 'Insight', company: 'Insight Cosmetics' },
  { brand: 'Dot & Key', company: 'Dot & Key' },
  { brand: 'Pilgrim', company: 'Pilgrim' },
  { brand: 'Aqualogica', company: 'Honasa Consumer' },
  { brand: 'WOW Skin Science', company: 'WOW Skin Science' },
];

const CATEGORY_KEYWORDS: Array<{ category: string; keywords: string[] }> = [
  {
    category: 'Skincare',
    keywords: [
      'serum',
      'face wash',
      'facewash',
      'cream',
      'moisturizer',
      'moisturiser',
      'cleanser',
      'sunscreen',
      'spf',
      'lotion',
      'toner',
      'scrub',
      'gel',
      'mask',
      'night cream',
      'day cream',
      'micellar',
    ],
  },
  {
    category: 'Makeup',
    keywords: [
      'lipstick',
      'lip color',
      'lip gloss',
      'lip balm',
      'foundation',
      'concealer',
      'compact',
      'primer',
      'kajal',
      'eyeliner',
      'mascara',
      'blush',
      'highlighter',
      'nail polish',
      'nail enamel',
      'sindoor',
      'bb cream',
      'cc cream',
    ],
  },
  {
    category: 'Haircare',
    keywords: [
      'shampoo',
      'conditioner',
      'hair oil',
      'hair serum',
      'hair mask',
      'hair color',
      'hair dye',
      'hair spa',
    ],
  },
  {
    category: 'Fragrance',
    keywords: ['perfume', 'deodorant', 'deo', 'body mist', 'eau de', 'cologne', 'attar'],
  },
];

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

export function normalizeScannerDate(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  const s = raw.trim();

  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  const ymdSlash = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(s);
  if (ymdSlash) {
    return `${ymdSlash[1]}-${ymdSlash[2].padStart(2, '0')}-${ymdSlash[3].padStart(2, '0')}`;
  }

  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const yr = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
      return `${yr}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const dMonY = /^(\d{1,2})[\s/-]+([A-Za-z]{3,9})[\s,/-]+(\d{2,4})$/.exec(s);
  if (dMonY) {
    const mon = MONTH_MAP[dMonY[2].toLowerCase()];
    if (mon) {
      const yr = dMonY[3].length === 2 ? `20${dMonY[3]}` : dMonY[3];
      return `${yr}-${mon}-${dMonY[1].padStart(2, '0')}`;
    }
  }

  const monYr = /^(\d{1,2})[/.-](\d{2,4})$/.exec(s);
  if (monYr) {
    const month = Number(monYr[1]);
    if (month >= 1 && month <= 12) {
      const yr = monYr[2].length === 2 ? `20${monYr[2]}` : monYr[2];
      return `${yr}-${String(month).padStart(2, '0')}-01`;
    }
  }

  return null;
}

export function buildSkuSuggestion(name: string, brandName?: string | null): string {
  const cleanTokens = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const brandPrefix = (brandName || cleanTokens[0] || 'PRD')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4);
  const skipFirst = !brandName || cleanTokens[0]?.toLowerCase() === brandName.toLowerCase();
  const tail = cleanTokens
    .slice(skipFirst ? 1 : 0, skipFirst ? 4 : 3)
    .map((t) => t.slice(0, 4).toUpperCase())
    .join('-');
  const combined = [brandPrefix, tail].filter(Boolean).join('-').replace(/-+/g, '-');
  return (combined || 'ITEM-100').slice(0, 24);
}

export function parseProductOcrText(
  rawText: string,
  detectedBarcode?: string | null,
): ScannedProductExtraction {
  const cleanText = (rawText || '').replace(/\r/g, '\n');
  const lines = cleanText
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 2);

  // Barcode detection
  let barcode: string | null = detectedBarcode?.trim() || null;
  if (!barcode) {
    const labeledBarcode = /(?:barcode|ean|upc|gtin)\s*[:#-]?\s*(\d{8,14})/i.exec(cleanText);
    if (labeledBarcode) {
      barcode = labeledBarcode[1];
    } else {
      const eanMatches = cleanText.match(/\b(?:890\d{10}|\d{13}|\d{12}|\d{8})\b/g);
      if (eanMatches && eanMatches.length > 0) {
        barcode = eanMatches[0];
      }
    }
  }

  // Pack size detection
  const packMatch = /\b(\d+(?:\.\d+)?\s*(?:ml|g|gm|gms|kg|l|ltr|pcs))\b/i.exec(cleanText);
  const packSize = packMatch ? packMatch[1].replace(/\s+/g, '').toLowerCase() : null;

  // Brand & company detection
  let brandName: string | null = null;
  let companyName: string | null = null;
  for (const entry of KNOWN_BRAND_TO_COMPANY) {
    const escaped = entry.brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(cleanText)) {
      brandName = entry.brand;
      companyName = entry.company;
      break;
    }
  }
  if (!companyName) {
    const mfdMatch = /(?:mfd\.?\s*by|manufactured\s*by|marketed\s*by)\s*[:.-]?\s*([A-Za-z0-9\s.&'()-]{3,50})/i.exec(
      cleanText,
    );
    if (mfdMatch) {
      companyName = mfdMatch[1].split(/[,\n]/)[0].trim();
    }
  }

  // Category detection
  let categoryName: string | null = null;
  const lowerAll = cleanText.toLowerCase();
  for (const cat of CATEGORY_KEYWORDS) {
    if (cat.keywords.some((kw) => lowerAll.includes(kw))) {
      categoryName = cat.category;
      break;
    }
  }

  // HSN code detection
  const hsnMatch = /\bHSN(?:\s*Code)?\s*[:#-]?\s*(\d{4,8})\b/i.exec(cleanText);
  let hsnCode: string | null = hsnMatch ? hsnMatch[1] : null;
  if (!hsnCode) {
    const cosmeticHsn = /\b(3303\d{0,4}|3304\d{0,4}|3305\d{0,4}|3307\d{0,4})\b/.exec(cleanText);
    if (cosmeticHsn) hsnCode = cosmeticHsn[1];
  }

  // MRP detection
  let mrp: number | null = null;
  const mrpPatterns = [
    /\bM\.?\s*R\.?\s*P\.?\s*(?:\(?\s*INCL\.?[^)]*\)?)?\s*(?:RS\.?|INR|₹|:|-|\s)*(\d{1,5}(?:\.\d{1,2})?)/i,
    /(?:₹|RS\.?|INR)\s*(\d{1,5}(?:\.\d{1,2})?)\s*(?:\/-|\b)/i,
  ];
  for (const pat of mrpPatterns) {
    const m = pat.exec(cleanText);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val > 0 && val < 100000) {
        mrp = val;
        break;
      }
    }
  }

  // GST % detection
  let taxPercent: number | null = null;
  const gstMatch = /\bGST\s*[@:]?\s*(\d{1,2}(?:\.\d+)?)\s*%/i.exec(cleanText);
  if (gstMatch) {
    taxPercent = Number(gstMatch[1]);
  } else {
    const cgst = /\bCGST\s*[@:]?\s*(\d{1,2}(?:\.\d+)?)\s*%/i.exec(cleanText);
    const sgst = /\bSGST\s*[@:]?\s*(\d{1,2}(?:\.\d+)?)\s*%/i.exec(cleanText);
    if (cgst && sgst) {
      taxPercent = Number(cgst[1]) + Number(sgst[1]);
    } else if (hsnCode && /^(3303|3304|3305|3307)/.test(hsnCode)) {
      taxPercent = 18;
    }
  }

  // Product Name scoring from OCR lines
  const boilerplateRegex =
    /^(m\.?r\.?p|rs\.?|inr|batch|b\.?\s*no|mfg|exp|use before|best before|ingredients|directions|caution|warning|manufactured|marketed|imported|packed|net\s*(wt|vol|qty)|incl\.?\s*of|customer\s*care|toll\s*free|www\.|http|email|made in|pin\b|\d{6,}$)/i;

  const candidateLines = lines.filter((line) => {
    if (line.length < 3 || line.length > 90) return false;
    if (boilerplateRegex.test(line)) return false;
    const alphaCount = (line.match(/[A-Za-z]/g) || []).length;
    return alphaCount >= 3;
  });

  let bestName = '';
  let bestScore = -1;
  for (let i = 0; i < Math.min(candidateLines.length, 8); i += 1) {
    const line = candidateLines[i];
    let score = 0;
    if (i === 0) score += 3;
    else if (i === 1) score += 2;
    if (brandName && new RegExp(`\\b${brandName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(line)) {
      score += 4;
    }
    if (CATEGORY_KEYWORDS.some((c) => c.keywords.some((kw) => line.toLowerCase().includes(kw)))) {
      score += 4;
    }
    if (packMatch && line.toLowerCase().includes(packMatch[1].toLowerCase())) {
      score += 2;
    }
    if (line.length >= 6 && line.length <= 60) score += 2;
    if (score > bestScore) {
      bestScore = score;
      bestName = line;
    }
  }

  // Combine adjacent brand line if best line doesn't already mention detected brand
  if (bestName && brandName && !bestName.toLowerCase().includes(brandName.toLowerCase())) {
    bestName = `${brandName} ${bestName}`;
  }
  if (bestName && packSize && !bestName.toLowerCase().replace(/\s+/g, '').includes(packSize)) {
    bestName = `${bestName} ${packSize}`;
  }
  if (!bestName && barcode) {
    bestName = brandName ? `${brandName} Product (${barcode.slice(-4)})` : `Scanned Product (${barcode.slice(-6)})`;
  }

  const name = bestName.trim();
  const skuSuggestion = buildSkuSuggestion(name || barcode || 'ITEM', brandName);

  return {
    name,
    skuSuggestion,
    barcode,
    brandName,
    companyName,
    categoryName,
    hsnCode,
    mrp,
    taxPercent,
    packSize,
    rawText: cleanText,
  };
}

function isInvoiceSummaryOrFooter(line: string): boolean {
  return /^(sub\s*total|subtotal|grand\s*total|total\s*(amount|qty|gst|tax|value)?|cgst|sgst|igst|round\s*off|net\s*(payable|amount|total)|amount\s*in\s*words|terms|bank\s*details|account\s*no|ifsc|authorised|authorized|signature|declaration|thank\s*you|e\.?\s*&\s*o\.?e)/i.test(
    line.trim(),
  );
}

function isInvoiceTableHeader(line: string): boolean {
  const low = line.toLowerCase();
  const hits = [
    /\b(item|product|description|particulars?|goods)\b/.test(low),
    /\b(qty|quantity)\b/.test(low),
    /\b(rate|price)\b/.test(low),
    /\b(amount|total|value)\b/.test(low),
    /\b(hsn|sac|gst|tax|batch|sl\.?\s*no|sr\.?\s*no|s\.?\s*no)\b/.test(low),
  ].filter(Boolean).length;
  return hits >= 3;
}

const PROTECTED_NUMBER_PRODUCT_FOLLOWERS =
  /^(?:in|carat|carats|star|stars|day|days|hour|hours|hrs|hr|million|step|steps|way|ways|layer|layers|shade|shades|color|colors|colour|colours|plus|x|ml|gm|gms|g|kg|ltr|ltrs|l|pc|pcs|nos|no|pack|packs|oz|fl|mm|cm)\b/i;

function stripLeadingSerialNumber(
  rawName: string,
  options?: { allowProtectedFollower?: boolean },
): { cleaned: string; strippedSerial: number | null } {
  let text = rawName.trim();
  if (!text) return { cleaned: '', strippedSerial: null };

  // Strip explicit labels or punctuated serials: "Sl No 1.", "Item 2:", "1.", "2)", "3 -", "#4"
  const explicitMatch =
    /^(?:(?:sl|sr|s)\.?\s*no\.?\s*#?\s*|item\s*#?\s*|#)?(\d{1,3})\s*(?:[).:|]+|-\s+)\s*(.+)$/i.exec(
      text,
    );
  if (explicitMatch && /[A-Za-z]/.test(explicitMatch[2])) {
    return {
      cleaned: explicitMatch[2].trim(),
      strippedSerial: Number(explicitMatch[1]),
    };
  }

  // Strip prefix keyword + bare integer: "Sl No 1 Lakme...", "S.No 2 Ponds..."
  const labeledBareMatch =
    /^(?:(?:sl|sr|s)\.?\s*no\.?|serial|item)\s*#?\s*(\d{1,3})\s+(.+)$/i.exec(text);
  if (labeledBareMatch && /[A-Za-z]/.test(labeledBareMatch[2])) {
    return {
      cleaned: labeledBareMatch[2].trim(),
      strippedSerial: Number(labeledBareMatch[1]),
    };
  }

  // Bare leading integer serial (e.g. "1 Lakme Eyeconic", "02 Ponds Cream", "4 5 in 1 Lipstick")
  const bareMatch = /^(\d{1,3})\s+(.+)$/.exec(text);
  if (bareMatch) {
    const n = Number(bareMatch[1]);
    const rest = bareMatch[2].trim();
    if (n >= 1 && n <= 500 && /[A-Za-z]{2,}/.test(rest)) {
      if (options?.allowProtectedFollower || !PROTECTED_NUMBER_PRODUCT_FOLLOWERS.test(rest)) {
        return {
          cleaned: rest,
          strippedSerial: n,
        };
      }
    }
  }

  return { cleaned: text, strippedSerial: null };
}

interface ParsedItemContext {
  hasSerialHeader?: boolean;
  hasHsnHeader?: boolean;
  gstBeforeDisc?: boolean;
}

function classifyInvoiceValueTokens(
  restTokens: string[],
  ctx?: ParsedItemContext,
): {
  hsnCode: string | null;
  batchNumber: string | null;
  expiryDate: string | null;
  manufacturingDate: string | null;
  skuOrBarcode: string | null;
  mrp: number | null;
  quantity: number;
  purchaseRate: number;
  discountPercent: number;
  taxPercent: number;
} | null {
  // Normalize tokens like ["18", "%"] into ["18%"] cleanly before classifying
  const normalizedTokens: string[] = [];
  for (let i = 0; i < restTokens.length; i += 1) {
    const cur = restTokens[i].trim();
    if (!cur) continue;
    if (cur === '%' && normalizedTokens.length > 0 && /^\d+(?:\.\d+)?$/.test(normalizedTokens[normalizedTokens.length - 1])) {
      normalizedTokens[normalizedTokens.length - 1] = `${normalizedTokens[normalizedTokens.length - 1]}%`;
      continue;
    }
    normalizedTokens.push(cur);
  }

  let hsnCode: string | null = null;
  let batchNumber: string | null = null;
  let expiryDate: string | null = null;
  let manufacturingDate: string | null = null;
  let skuOrBarcode: string | null = null;
  const numericVals: number[] = [];
  const percentVals: number[] = [];

  for (const token of normalizedTokens) {
    if (
      !hsnCode &&
      numericVals.length === 0 &&
      (/^(?:3[34]\d{2,6}|[1-9]\d{3}|[1-9]\d{5})$/.test(token) ||
        (ctx?.hasHsnHeader && /^[1-9]\d{7}$/.test(token)))
    ) {
      hsnCode = token;
      continue;
    }
    if (/^\d{8,14}$/.test(token) && !skuOrBarcode) {
      skuOrBarcode = token;
      continue;
    }
    if (/^(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{1,2}[/.-]\d{2,4}|\d{4}[/.-]\d{1,2}[/.-]\d{1,2})$/.test(token)) {
      const parsedDt = normalizeScannerDate(token);
      if (parsedDt) {
        if (!expiryDate) expiryDate = parsedDt;
        else if (!manufacturingDate) manufacturingDate = parsedDt;
      }
      continue;
    }
    if (/%$/.test(token)) {
      const pv = Number(token.replace('%', '').trim());
      if (Number.isFinite(pv) && pv >= 0 && pv <= 100) percentVals.push(pv);
      continue;
    }
    if (/^[A-Z][A-Z0-9-]{2,15}$/i.test(token) && /\d/.test(token) && !batchNumber) {
      batchNumber = token;
      continue;
    }
    const numCleaned = token
      .replace(/[₹,]/g, '')
      .replace(/\s*(?:pcs|nos|no|box|boxes|btl|bottles?|units?|pc|pkt|pkts|bag|bags|jar|jars|tube|tubes|strip|strips|doz|dz)\.?$/i, '');
    if (/^\d+(?:\.\d+)?$/.test(numCleaned)) {
      numericVals.push(Number(numCleaned));
    }
  }

  if (numericVals.length < 2) return null;

  let mrp: number | null = null;
  let quantity = 1;
  let purchaseRate = 0;

  if (numericVals.length >= 4) {
    // Common Indian distributor columns: [MRP], Qty, Rate, ..., Amount
    const firstLooksMrp = numericVals[0] > numericVals[1] && numericVals[1] <= 500;
    if (firstLooksMrp) {
      mrp = numericVals[0];
      quantity = Math.max(1, Math.round(numericVals[1]));
      purchaseRate = numericVals[2];
    } else {
      quantity = Math.max(1, Math.round(numericVals[0]));
      purchaseRate = numericVals[1];
    }
  } else {
    quantity = Math.max(1, Math.round(numericVals[0]));
    purchaseRate = numericVals[1];
  }

  let taxPercent = 18;
  let discountPercent = 0;
  if (percentVals.length === 1) {
    taxPercent = percentVals[0] <= 28 ? percentVals[0] : 18;
  } else if (percentVals.length >= 2) {
    if (ctx?.gstBeforeDisc && percentVals[0] <= 28) {
      taxPercent = percentVals[0];
      discountPercent = percentVals[percentVals.length - 1];
    } else {
      taxPercent = percentVals[percentVals.length - 1] <= 28 ? percentVals[percentVals.length - 1] : 18;
      discountPercent = percentVals[0];
    }
  }

  return {
    hsnCode,
    batchNumber,
    expiryDate,
    manufacturingDate,
    skuOrBarcode,
    mrp,
    quantity,
    purchaseRate,
    discountPercent,
    taxPercent,
  };
}

function parseLabeledItemLine(line: string): ScannedPurchaseBillItem | null {
  if (!/(qty|rate|mrp|batch|hsn|gst)/i.test(line)) return null;

  const qtyMatch = /\bqty\s*[:=-]?\s*(\d+(?:\.\d+)?)/i.exec(line);
  const rateMatch = /\brate\s*[:=-]?\s*(?:rs\.?|₹)?\s*(\d+(?:\.\d+)?)/i.exec(line);
  const mrpMatch = /\bmrp\s*[:=-]?\s*(?:rs\.?|₹)?\s*(\d+(?:\.\d+)?)/i.exec(line);
  const discMatch = /\bdisc(?:ount)?\s*%?\s*[:=-]?\s*(\d+(?:\.\d+)?)\s*%?/i.exec(line);
  const gstMatch = /\bgst\s*%?\s*[:=-]?\s*(\d+(?:\.\d+)?)\s*%?/i.exec(line);
  const hsnMatch = /\bhsn\s*[:=-]?\s*(\d{4,8})/i.exec(line);
  const batchMatch = /\bbatch\s*(?:no\.?)?\s*[:=-]?\s*([A-Z0-9][A-Z0-9\-/]{1,18})/i.exec(line);
  const expMatch = /\bexp(?:iry)?\s*(?:dt|date)?\s*[:=-]?\s*([0-9A-Za-z/-]{4,12})/i.exec(line);
  const mfgMatch = /\bmfg\s*(?:dt|date)?\s*[:=-]?\s*([0-9A-Za-z/-]{4,12})/i.exec(line);
  const skuMatch = /\b(?:sku|code|barcode)\s*[:=-]?\s*([A-Z0-9-]{4,20})/i.exec(line);

  if (!qtyMatch && !rateMatch) return null;

  // Product name sits before the first Pipe or metadata tag
  const rawProdName = line
    .split(/\s*\|\s*|\b(?:hsn|batch|mfg|exp|qty|rate|mrp|disc|gst|sku|code|barcode)\b/i)[0]
    .trim();
  const strippedName = stripLeadingSerialNumber(rawProdName).cleaned;

  if (strippedName.length < 2 || isInvoiceSummaryOrFooter(strippedName)) return null;

  const quantity = Math.max(1, Math.round(Number(qtyMatch?.[1] || 1)));
  const purchaseRate = Math.max(0, Number(rateMatch?.[1] || 0));
  const mrp = mrpMatch ? Number(mrpMatch[1]) : null;
  const discountPercent = Math.min(100, Math.max(0, Number(discMatch?.[1] || 0)));
  const taxPercent = Math.min(100, Math.max(0, Number(gstMatch?.[1] || 18)));

  return {
    productName: strippedName,
    skuOrBarcode: skuMatch?.[1] ?? null,
    hsnCode: hsnMatch?.[1] ?? null,
    batchNumber: batchMatch?.[1] ?? null,
    manufacturingDate: normalizeScannerDate(mfgMatch?.[1]),
    expiryDate: normalizeScannerDate(expMatch?.[1]),
    quantity,
    purchaseRate,
    mrp,
    discountPercent,
    taxPercent,
  };
}

function parseTabularItemLine(line: string, ctx?: ParsedItemContext): ScannedPurchaseBillItem | null {
  const trimmed = line.replace(/(\d+(?:\.\d+)?)\s+%/g, '$1%').trim();
  if (!trimmed || isInvoiceSummaryOrFooter(trimmed) || isInvoiceTableHeader(trimmed)) return null;

  // Split by pipe, tab, or 2+ spaces first for clean PDF.js columns
  const cols = trimmed
    .split(/\t+|\s{2,}|\s*\|\s*/)
    .map((c) => c.trim())
    .filter(Boolean);

  if (cols.length >= 3) {
    let idx = 0;
    if (/^(?:(?:sl|sr|s)\.?\s*no\.?|#)?\s*\d{1,3}[.)|:-]?$/i.test(cols[0])) {
      idx = 1;
    }
    const rawColName = cols[idx];
    if (!rawColName || rawColName.length < 2 || !/[A-Za-z]{2,}/.test(rawColName)) return null;
    if (isInvoiceSummaryOrFooter(rawColName)) return null;

    const rest = cols
      .slice(idx + 1)
      .flatMap((c) => c.split(/\s+/))
      .map((c) => c.trim())
      .filter(Boolean);
    const classified = classifyInvoiceValueTokens(rest, ctx);

    if (classified) {
      const cleanedName = stripLeadingSerialNumber(rawColName).cleaned;
      if (!cleanedName || cleanedName.length < 2 || !/[A-Za-z]{2,}/.test(cleanedName)) return null;
      return {
        productName: cleanedName,
        ...classified,
      };
    }
  }

  // Fallback for single-space Tally / OCR lines: strip optional serial prefix, split name vs numeric tail
  const singleTailMatch =
    /^(.{3,90}?)\s+((?:(?:3[34]\d{2,6}|[1-9]\d{3}|[1-9]\d{5}|[1-9]\d{7})\s+)?(?:\d{1,2}(?:\.\d+)?%\s+)?\d{1,5}(?:\.\d+)?(?:\s*(?:pcs|nos|no|box|boxes|btl|bottles?|units?|pc|pkt|pkts|bag|bags|jar|jars|tube|tubes|strip|strips|doz|dz)\.?)?\s+[₹]?\d[\d,]*(?:\.\d{1,2})?(?:\s+[₹,A-Za-z0-9./%-]+)*)$/i.exec(
      trimmed,
    );
  if (singleTailMatch) {
    const candidateRawName = stripLeadingSerialNumber(singleTailMatch[1]).cleaned;
    if (
      candidateRawName.length >= 2 &&
      /[A-Za-z]{2,}/.test(candidateRawName) &&
      !isInvoiceSummaryOrFooter(candidateRawName)
    ) {
      const tailTokens = singleTailMatch[2].split(/\s+/).filter(Boolean);
      const classified = classifyInvoiceValueTokens(tailTokens, ctx);
      if (classified) {
        return {
          productName: candidateRawName,
          ...classified,
        };
      }
    }
  }

  return null;
}

function stripSequentialRowSerials(items: ScannedPurchaseBillItem[]): ScannedPurchaseBillItem[] {
  if (items.length < 2) return items;

  // Detect any remaining bare sequential integers ("1 ...", "2 ...", "3 ...", "4 ...") across items
  const leadingNums = items.map((it) => {
    const m = /^(\d{1,3})\s+(.+)$/.exec(it.productName.trim());
    return m && /[A-Za-z]{2,}/.test(m[2]) ? { num: Number(m[1]), rest: m[2].trim() } : null;
  });

  // Count how many rows form an increasing positive integer sequence (e.g. 1, 2, 3...)
  let prev = 0;
  let seqMatches = 0;
  for (const entry of leadingNums) {
    if (entry && entry.num > prev && entry.num <= prev + 2) {
      seqMatches += 1;
      prev = entry.num;
    }
  }

  if (seqMatches < 2) return items;

  prev = 0;
  return items.map((it, idx) => {
    const entry = leadingNums[idx];
    if (entry && entry.num > prev && entry.num <= prev + 2) {
      prev = entry.num;
      return { ...it, productName: entry.rest };
    }
    return it;
  });
}

export function parsePurchaseBillText(rawText: string): ScannedPurchaseBillExtraction {
  const cleanText = (rawText || '').replace(/\r/g, '\n');
  const lines = cleanText
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  // Header region stops at the item table header if found
  const tableHeaderIdx = lines.findIndex((l) => isInvoiceTableHeader(l));
  const headerLines = tableHeaderIdx > 0 ? lines.slice(0, tableHeaderIdx) : lines.slice(0, 15);
  const headerText = headerLines.join('\n');

  // GSTIN extraction (skip buyer/recipient GSTIN if labeled)
  let supplierGstin: string | null = null;
  const gstinRegex = /\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/gi;
  for (const line of headerLines) {
    if (/\b(buyer|bill\s*to|ship\s*to|recipient|consignee|customer)\b/i.test(line)) continue;
    const gm = gstinRegex.exec(line);
    gstinRegex.lastIndex = 0;
    if (gm) {
      supplierGstin = gm[1].toUpperCase();
      break;
    }
  }
  if (!supplierGstin) {
    const anyGm = gstinRegex.exec(cleanText);
    if (anyGm) supplierGstin = anyGm[1].toUpperCase();
  }

  // Supplier Mobile
  let supplierMobile: string | null = null;
  const mobMatch = /(?:mob(?:ile)?|ph(?:one)?|tel|contact)?[:.\s-]*(?:\+?91[\s-]*)?([6-9]\d{9})\b/i.exec(
    headerText,
  );
  if (mobMatch) supplierMobile = mobMatch[1];

  // Invoice Number
  let supplierInvoiceNumber: string | null = null;
  const invMatch =
    /(?:tax\s+)?(?:invoice|inv|bill|voucher)\s*(?:no\.?|number|#)\s*[:.-]?\s*([A-Z0-9][A-Z0-9\-/]{1,28})/i.exec(
      cleanText,
    );
  if (invMatch && !/^(date|dt|no|amount|gst|tax)$/i.test(invMatch[1])) {
    supplierInvoiceNumber = invMatch[1].trim();
  }

  // Purchase Date
  let purchaseDate: string | null = null;
  const labeledDate =
    /(?:bill\s*date|inv(?:oice)?\s*date|dated|date)\s*[:.-]?\s*(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}[\s/-]+[A-Za-z]{3,9}[\s,/-]+\d{2,4})/i.exec(
      cleanText,
    );
  if (labeledDate) {
    purchaseDate = normalizeScannerDate(labeledDate[1]);
  } else {
    const firstDate = /\b(\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}-\d{2}-\d{2})\b/.exec(headerText);
    if (firstDate) purchaseDate = normalizeScannerDate(firstDate[1]);
  }

  // Supplier Name
  let supplierName: string | null = null;
  const explicitSupplier =
    /(?:supplier|seller|vendor|from)\s*[:.-]\s*([^\n]{2,100})/i.exec(headerText);
  if (explicitSupplier) {
    supplierName = explicitSupplier[1]
      .replace(/\s+(?:gstin|invoice|inv|mob|ph)\b.*$/i, '')
      .trim();
  } else {
    const firmKeywords = /\b(m\/s|traders|cosmetics|agency|agencies|enterprises|distributors|distributor|pvt\.?\s*ltd|llp|pharma|marketing|impex|exports|beauty|emporium)\b/i;
    const headerSkip =
      /^(tax\s+invoice|invoice|original|duplicate|triplicate|bill\s+of\s+supply|gstin|bill\s*to|ship\s*to|buyer|date|page\s+\d)/i;
    const firmCandidate =
      headerLines.find((l) => !headerSkip.test(l.trim()) && firmKeywords.test(l)) ||
      headerLines.find((l) => {
        const t = l.trim();
        return !headerSkip.test(t) && t.length >= 4 && t.length <= 70 && /[A-Za-z]{3,}/.test(t);
      });
    if (firmCandidate) {
      supplierName = firmCandidate
        .replace(/\s+(?:gstin|mob|ph)\b.*$/i, '')
        .trim();
    }
  }

  // Line Items extraction
  const tableHeaderLine = tableHeaderIdx >= 0 ? lines[tableHeaderIdx] : '';
  const headerLower = tableHeaderLine.toLowerCase();
  const gstPos = headerLower.search(/\bgst|tax\b/);
  const discPos = headerLower.search(/\bdisc/);
  const itemCtx: ParsedItemContext = {
    hasSerialHeader: /\b(sl\.?\s*no|sr\.?\s*no|s\.?\s*no|sno|serial)\b|^\s*#/i.test(tableHeaderLine),
    hasHsnHeader: /\b(hsn|sac)\b/i.test(tableHeaderLine),
    gstBeforeDisc: gstPos >= 0 && (discPos === -1 || gstPos < discPos),
  };

  let items: ScannedPurchaseBillItem[] = [];
  const startRow = tableHeaderIdx >= 0 ? tableHeaderIdx + 1 : 0;
  for (let i = startRow; i < lines.length; i += 1) {
    const line = lines[i];
    if (isInvoiceSummaryOrFooter(line)) {
      if (/^(grand\s*total|total\s+amount|net\s+payable)/i.test(line.trim()) && items.length > 0) {
        break;
      }
      continue;
    }

    const parsed = parseLabeledItemLine(line) || parseTabularItemLine(line, itemCtx);
    if (parsed) {
      items.push(parsed);
    } else if (items.length > 0 && /\b(batch|exp|mfg|hsn)\b/i.test(line)) {
      // Attach continuation metadata line (e.g. "Batch: B123 Exp: 12/2027") to previous item
      const prev = items[items.length - 1];
      const batchM = /\bbatch\s*(?:no\.?)?\s*[:=-]?\s*([A-Z0-9][A-Z0-9\-/]{1,18})/i.exec(line);
      const expM = /\bexp(?:iry)?\s*[:=-]?\s*([0-9A-Za-z/-]{4,12})/i.exec(line);
      const hsnM = /\bhsn\s*[:=-]?\s*(\d{4,8})/i.exec(line);
      if (batchM && !prev.batchNumber) prev.batchNumber = batchM[1];
      if (expM && !prev.expiryDate) prev.expiryDate = normalizeScannerDate(expM[1]);
      if (hsnM && !prev.hsnCode) prev.hsnCode = hsnM[1];
    }
  }

  items = stripSequentialRowSerials(items);

  return {
    supplierName,
    supplierGstin,
    supplierMobile,
    supplierAddress: null,
    supplierCity: null,
    supplierState: null,
    supplierPinCode: null,
    supplierInvoiceNumber,
    purchaseDate,
    items,
  };
}

export function stripDataUriBase64(
  input: string,
  fallbackMime = 'image/jpeg',
): { base64: string; mimeType: string } {
  const trimmed = input.trim();
  const match = /^data:([^;]+);base64,(.+)$/i.exec(trimmed);
  if (match) {
    const base64 = match[2].replace(/\s+/g, '');
    const mimeType =
      match[1] || (base64.startsWith('JVBERi0') ? 'application/pdf' : fallbackMime);
    return { mimeType, base64 };
  }
  const base64 = trimmed.replace(/\s+/g, '');
  const mimeType = base64.startsWith('JVBERi0') ? 'application/pdf' : fallbackMime;
  return { mimeType, base64 };
}

function normalizeTokens(str: string | null | undefined): string[] {
  if (!str) return [];
  return str
    .toLowerCase()
    .replace(/(\d+)\s+(ml|g|gm|gms|kg|l|ltr|pcs|pc|pack)\b/gi, '$1$2')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function normalizeNameKey(str: string | null | undefined): string {
  return normalizeTokens(str).join(' ');
}

function extractPackTokens(tokens: string[]): string[] {
  return tokens.filter((t) => /^\d+(ml|g|gm|gms|kg|l|ltr|pcs|pc|pack)?$/.test(t));
}

export function findBestNameMatch<T extends { id: string; name: string }>(
  query: string | null | undefined,
  candidates: T[],
  options: { minScore?: number; strictPackSize?: boolean } = {},
): T | null {
  if (!query?.trim()) return null;
  const qLower = query.trim().toLowerCase();
  const qNorm = normalizeNameKey(query);
  const exact = candidates.find(
    (c) =>
      c.name.trim().toLowerCase() === qLower ||
      (qNorm.length > 0 && normalizeNameKey(c.name) === qNorm),
  );
  if (exact) return exact;

  const qTokens = normalizeTokens(query);
  if (qTokens.length === 0) return null;
  const qPacks = options.strictPackSize ? extractPackTokens(qTokens) : [];
  const minScore = options.minScore ?? 0.5;

  let best: T | null = null;
  let bestScore = 0;

  for (const c of candidates) {
    const cTokens = normalizeTokens(c.name);
    if (cTokens.length === 0) continue;
    if (options.strictPackSize && qPacks.length > 0) {
      const cPacks = extractPackTokens(cTokens);
      if (cPacks.length > 0 && qPacks.some((qp) => !cPacks.includes(qp))) {
        continue;
      }
    }
    const overlap = qTokens.filter((t) => cTokens.some((ct) => ct.includes(t) || t.includes(ct))).length;
    const score = overlap / Math.max(qTokens.length, cTokens.length);
    if (score >= minScore && score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

export function matchSupplierCandidate<
  T extends { id: string; name: string; gstin: string | null; mobile?: string | null },
>(
  supplierName: string | null | undefined,
  supplierGstin: string | null | undefined,
  suppliers: T[],
  supplierMobile?: string | null,
): T | null {
  if (supplierGstin?.trim()) {
    const gUpper = supplierGstin.trim().toUpperCase();
    const byGstin = suppliers.find((s) => s.gstin?.trim().toUpperCase() === gUpper);
    if (byGstin) return byGstin;
  }
  const cleanMob = supplierMobile?.replace(/\D/g, '').slice(-10);
  if (cleanMob && cleanMob.length === 10) {
    const byMobile = suppliers.find(
      (s) => s.mobile && s.mobile.replace(/\D/g, '').slice(-10) === cleanMob,
    );
    if (byMobile) return byMobile;
  }
  return findBestNameMatch(supplierName, suppliers, { minScore: 0.6 });
}

export function matchProductCandidate<
  T extends { id: string; name: string; sku: string; barcode: string | null },
>(
  productName: string | null | undefined,
  skuOrBarcode: string | null | undefined,
  products: T[],
): T | null {
  if (skuOrBarcode?.trim()) {
    const code = skuOrBarcode.trim().toLowerCase();
    const exactCode = products.find(
      (p) =>
        p.sku.trim().toLowerCase() === code ||
        (p.barcode && p.barcode.trim().toLowerCase() === code),
    );
    if (exactCode) return exactCode;
  }
  return findBestNameMatch(productName, products, {
    minScore: 0.78,
    strictPackSize: true,
  });
}
