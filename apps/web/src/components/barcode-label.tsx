'use client';

import React from 'react';

// Standard Code-39 encoding patterns (n=narrow, w=wide) for digits, A-Z, -, ., space
const CODE39_MAP: Record<string, string> = {
  '0': 'nnnwwnwnn',
  '1': 'wnnwnnnnw',
  '2': 'nnwwnnnnw',
  '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn',
  '6': 'nnwwwnnnn',
  '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn',
  '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw',
  B: 'nnwnnwnnw',
  C: 'wnwnnwnnn',
  D: 'nnnnwwnnw',
  E: 'wnnnwwnnn',
  F: 'nnwnwwnnn',
  G: 'nnnnnwwnw',
  H: 'wnnnnwwnn',
  I: 'nnwnnwwnn',
  J: 'nnnnwwwnn',
  K: 'wnnnnnnww',
  L: 'nnwnnnnww',
  M: 'wnwnnnnwn',
  N: 'nnnnwnnww',
  O: 'wnnnwnnwn',
  P: 'nnwnwnnwn',
  Q: 'nnnnnnwww',
  R: 'wnnnnnwwn',
  S: 'nnwnnnwwn',
  T: 'nnnnwnwwn',
  U: 'wwnnnnnnw',
  V: 'nwwnnnnnw',
  W: 'wwwnnnnnn',
  X: 'nwnnwnnnw',
  Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw',
  '.': 'wwnnnnwnn',
  ' ': 'nwwnnnwnn',
  '*': 'nwnnwnwnn',
};

export function BarcodeSvg({
  value,
  height = 42,
}: {
  value: string;
  height?: number;
}) {
  const sanitized = `*${String(value || 'ITEM')
    .toUpperCase()
    .replace(/[^A-Z0-9\-. ]/g, '-')}*`;

  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 4;

  for (let i = 0; i < sanitized.length; i++) {
    const pattern = CODE39_MAP[sanitized[i]] || CODE39_MAP['-'];
    for (let j = 0; j < pattern.length; j++) {
      const width = pattern[j] === 'w' ? 3 : 1;
      if (j % 2 === 0) {
        bars.push({ x: cursor, w: width });
      }
      cursor += width;
    }
    cursor += 1; // inter-character gap
  }

  return (
    <svg
      viewBox={`0 0 ${cursor + 4} ${height}`}
      className="h-auto w-full max-w-[220px]"
      role="img"
      aria-label={`Barcode ${value}`}
    >
      <rect x={0} y={0} width={cursor + 4} height={height} fill="#ffffff" />
      {bars.map((b, idx) => (
        <rect key={idx} x={b.x} y={2} width={b.w} height={height - 4} fill="#0f172a" />
      ))}
    </svg>
  );
}
