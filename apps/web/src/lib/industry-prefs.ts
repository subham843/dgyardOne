'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  resolveIndustryFlags,
  type IndustryFeatureFlags,
  type IndustryProfileCode,
} from '@dgyard/shared';
import { apiFetch, readInstantCache } from './api-client';

export interface BusinessIndustryPreferences extends IndustryFeatureFlags {
  id?: string;
  name?: string;
  legalName?: string | null;
  tagline?: string | null;
  gstin?: string | null;
  phone?: string | null;
  logoDataUrl?: string | null;
  upiId?: string | null;
  upiPayeeName?: string | null;
  defaultTdsPercent?: number;
  defaultTcsPercent?: number;
  allowNegativeStock?: boolean;
}

const DEFAULT_PREFS: BusinessIndustryPreferences = {
  ...resolveIndustryFlags(null),
  upiId: null,
  upiPayeeName: null,
  defaultTdsPercent: 0,
  defaultTcsPercent: 0,
  allowNegativeStock: false,
};

export function useBusinessPreferences() {
  const [prefs, setPrefs] = useState<BusinessIndustryPreferences>(() => {
    const cached = readInstantCache<Partial<BusinessIndustryPreferences>>('/business/preferences');
    return {
      ...DEFAULT_PREFS,
      ...cached,
      ...resolveIndustryFlags(cached),
    };
  });

  const refresh = useCallback(async () => {
    try {
      const live = await apiFetch<Partial<BusinessIndustryPreferences>>('/business/preferences');
      setPrefs({
        ...DEFAULT_PREFS,
        ...live,
        ...resolveIndustryFlags({
          industryType: live.industryType as IndustryProfileCode | undefined,
          enableBatchNumber: live.enableBatchNumber,
          enableMfgDate: live.enableMfgDate,
          enableExpiryDate: live.enableExpiryDate,
          enableVariantMatrix: live.enableVariantMatrix,
          enableSerialTracking: live.enableSerialTracking,
          enableMultiUom: live.enableMultiUom,
          enableBomProduction: live.enableBomProduction,
        }),
      });
    } catch {
      // keep cached fallback when offline
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { prefs, refreshPrefs: refresh };
}
