const STATE_CODES: Record<string, string> = {
  '01': 'jammu and kashmir',
  '02': 'himachal pradesh',
  '03': 'punjab',
  '04': 'chandigarh',
  '05': 'uttarakhand',
  '06': 'haryana',
  '07': 'delhi',
  '08': 'rajasthan',
  '09': 'uttar pradesh',
  '10': 'bihar',
  '11': 'sikkim',
  '12': 'arunachal pradesh',
  '13': 'nagaland',
  '14': 'manipur',
  '15': 'mizoram',
  '16': 'tripura',
  '17': 'meghalaya',
  '18': 'assam',
  '19': 'west bengal',
  '20': 'jharkhand',
  '21': 'odisha',
  '22': 'chhattisgarh',
  '23': 'madhya pradesh',
  '24': 'gujarat',
  '25': 'dadra and nagar haveli and daman and diu',
  '26': 'dadra and nagar haveli and daman and diu',
  '27': 'maharashtra',
  '28': 'andhra pradesh',
  '29': 'karnataka',
  '30': 'goa',
  '31': 'lakshadweep',
  '32': 'kerala',
  '33': 'tamil nadu',
  '34': 'puducherry',
  '35': 'andaman and nicobar islands',
  '36': 'telangana',
  '37': 'andhra pradesh',
  '38': 'ladakh',
};

function stateIdentity(gstin?: string | null, state?: string | null): string | null {
  const gstinCode = gstin?.trim().match(/^(\d{2})/)?.[1];
  if (gstinCode) return STATE_CODES[gstinCode] ?? gstinCode;
  const normalizedState = state?.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalizedState) return null;
  const match = Object.values(STATE_CODES).find((name) => name === normalizedState);
  return match ?? normalizedState;
}

export function isInterStateSupply(
  sellerGstin?: string | null,
  sellerState?: string | null,
  buyerGstin?: string | null,
  buyerState?: string | null,
): boolean {
  const seller = stateIdentity(sellerGstin, sellerState);
  const buyer = stateIdentity(buyerGstin, buyerState);
  return Boolean(seller && buyer && seller !== buyer);
}

export function splitGstAmount(
  taxAmount: number,
  interState: boolean,
): { cgstAmount: number; sgstAmount: number; igstAmount: number } {
  if (interState) {
    return { cgstAmount: 0, sgstAmount: 0, igstAmount: taxAmount };
  }
  const cgstAmount = Math.round((taxAmount / 2 + Number.EPSILON) * 100) / 100;
  return {
    cgstAmount,
    sgstAmount: Math.round((taxAmount - cgstAmount + Number.EPSILON) * 100) / 100,
    igstAmount: 0,
  };
}
