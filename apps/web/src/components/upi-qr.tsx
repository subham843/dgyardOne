'use client';

import React, { useEffect, useState } from 'react';
import { buildUpiPaymentUri } from '@dgyard/shared';
import QRCode from 'qrcode';

export function UpiQrBadge({
  upiId,
  payeeName,
  amount,
  reference,
  customQrDataUrl,
  size = 96,
}: {
  upiId?: string | null;
  payeeName?: string | null;
  amount: number;
  reference: string;
  customQrDataUrl?: string | null;
  size?: number;
}) {
  const [svgMarkup, setSvgMarkup] = useState<string>('');
  const cleanCustomQr = customQrDataUrl?.trim() || '';

  useEffect(() => {
    if (cleanCustomQr) {
      setSvgMarkup('');
      return;
    }
    const cleanId = upiId?.trim();
    if (!cleanId) {
      setSvgMarkup('');
      return;
    }
    const uri = buildUpiPaymentUri({
      upiId: cleanId,
      payeeName: payeeName?.trim() || 'D.G.Yard One Merchant',
      amount,
      reference,
    });
    let active = true;
    void QRCode.toString(uri, { type: 'svg', margin: 1, width: size })
      .then((svg) => {
        if (active) setSvgMarkup(svg);
      })
      .catch(() => {
        if (active) setSvgMarkup('');
      });
    return () => {
      active = false;
    };
  }, [cleanCustomQr, upiId, payeeName, amount, reference, size]);

  if (!cleanCustomQr && (!upiId?.trim() || !svgMarkup)) return null;

  return (
    <div className="inline-flex flex-col items-center rounded-lg border border-slate-300 bg-white p-2 text-center">
      {cleanCustomQr ? (
        <img
          src={cleanCustomQr}
          alt="Bank Payment QR Code"
          style={{ width: size, height: size }}
          className="object-contain"
        />
      ) : (
        <div
          className="overflow-hidden"
          style={{ width: size, height: size }}
          dangerouslySetInnerHTML={{ __html: svgMarkup }}
        />
      )}
      <div className="mt-1 text-[9px] font-bold uppercase tracking-wider text-slate-700">
        Scan &amp; Pay
      </div>
      {upiId?.trim() && <div className="font-mono text-[9px] text-slate-500">{upiId}</div>}
    </div>
  );
}
