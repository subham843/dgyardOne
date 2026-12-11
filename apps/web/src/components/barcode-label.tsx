'use client';

import React from 'react';
import { encodeCode128B } from '@/lib/code128';

export function BarcodeSvg({
  value,
  height = 42,
}: {
  value: string;
  height?: number;
}) {
  const { bars, totalWidth } = encodeCode128B(String(value || 'ITEM'));
  const pad = 4;

  return (
    <svg
      viewBox={`0 0 ${totalWidth + pad * 2} ${height}`}
      className="h-auto w-full max-w-[220px]"
      role="img"
      aria-label={`Barcode ${value}`}
    >
      <rect x={0} y={0} width={totalWidth + pad * 2} height={height} fill="#ffffff" />
      {bars.map((b, idx) => (
        <rect key={idx} x={b.x + pad} y={2} width={b.width} height={height - 4} fill="#0f172a" />
      ))}
    </svg>
  );
}
