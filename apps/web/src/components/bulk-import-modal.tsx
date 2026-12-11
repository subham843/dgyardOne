'use client';

import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';

export interface BulkImportColumn {
  key: string;
  label: string;
  required?: boolean;
  type?: 'string' | 'number';
  sample: string;
}

interface BulkImportModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  endpoint: string;
  sampleFilename: string;
  columns: BulkImportColumn[];
  onImported: () => void | Promise<void>;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseTableText(
  raw: string,
  columns: BulkImportColumn[],
): { rows: Array<Record<string, unknown>>; parseError?: string } {
  const lines = raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    return { rows: [], parseError: 'Provide a header row plus at least 1 data row.' };
  }

  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const rawHeaders = splitDelimitedLine(lines[0], delimiter).map((h) =>
    h.toLowerCase().replace(/[^a-z0-9]/g, ''),
  );

  const headerToCol = new Map<number, BulkImportColumn>();
  for (const col of columns) {
    const keyNorm = col.key.toLowerCase().replace(/[^a-z0-9]/g, '');
    const labelNorm = col.label.toLowerCase().replace(/[^a-z0-9]/g, '');
    const idx = rawHeaders.findIndex((h) => h === keyNorm || h === labelNorm);
    if (idx !== -1) headerToCol.set(idx, col);
  }

  const missingReq = columns.filter(
    (c) => c.required && ![...headerToCol.values()].some((matched) => matched.key === c.key),
  );
  if (missingReq.length > 0) {
    return {
      rows: [],
      parseError: `Missing required column(s): ${missingReq.map((c) => c.key).join(', ')}`,
    };
  }

  const rows: Array<Record<string, unknown>> = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cells = splitDelimitedLine(lines[i], delimiter);
    const obj: Record<string, unknown> = {};
    let hasValue = false;
    for (const [colIdx, col] of headerToCol.entries()) {
      const val = (cells[colIdx] ?? '').trim();
      if (!val) continue;
      hasValue = true;
      if (col.type === 'number') {
        const num = Number(val.replace(/[,₹\s]/g, ''));
        if (Number.isFinite(num)) obj[col.key] = num;
      } else {
        obj[col.key] = val;
      }
    }
    if (hasValue) rows.push(obj);
  }

  if (rows.length === 0) {
    return { rows: [], parseError: 'No non-empty rows found to import.' };
  }
  return { rows: rows.slice(0, 500) };
}

export function BulkImportModal({
  open,
  onClose,
  title,
  subtitle,
  endpoint,
  sampleFilename,
  columns,
  onImported,
}: BulkImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    createdCount: number;
    skippedCount: number;
    errors: Array<{ row: number; reason: string }>;
  } | null>(null);

  const parsed = useMemo(() => {
    if (!rawText.trim()) return { rows: [] };
    return parseTableText(rawText, columns);
  }, [rawText, columns]);

  if (!open) return null;

  function handleDownloadTemplate() {
    const header = columns.map((c) => c.key).join(',');
    const sample = columns
      .map((c) => (c.sample.includes(',') ? `"${c.sample}"` : c.sample))
      .join(',');
    const csv = `${header}\n${sample}\n`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = sampleFilename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setResult(null);
    const text = await file.text();
    setRawText(text);
    e.target.value = '';
  }

  async function handleImport() {
    if (parsed.rows.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{
        createdCount: number;
        skippedCount: number;
        errors: Array<{ row: number; reason: string }>;
      }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ items: parsed.rows }),
      });
      setResult(res);
      if (res.createdCount > 0) {
        await onImported();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk import failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
              <FileSpreadsheet className="h-4 w-4 text-indigo-600" />
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3">
            <div className="text-slate-700">
              Columns:{' '}
              <span className="font-mono font-semibold text-indigo-900">
                {columns.map((c) => (c.required ? `${c.key}*` : c.key)).join(', ')}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 font-bold text-indigo-700 hover:bg-indigo-50"
              >
                <Download className="h-3.5 w-3.5" />
                Sample CSV Template
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700">
                <Upload className="h-3.5 w-3.5" />
                Upload .CSV
                <input type="file" accept=".csv,.txt,.tsv" className="hidden" onChange={(e) => void handleFileUpload(e)} />
              </label>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-semibold text-slate-700">
              Or paste rows directly from Excel / Google Sheets (max 500 rows per batch)
            </label>
            <textarea
              rows={6}
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                setResult(null);
              }}
              placeholder={`${columns.map((c) => c.key).join(',')}\n${columns.map((c) => c.sample).join(',')}`}
              className="w-full rounded-xl border border-slate-300 bg-slate-50/60 p-3 font-mono text-[11px] focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>

          {parsed.parseError && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 font-semibold text-amber-800">
              {parsed.parseError}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700">
              {error}
            </div>
          )}

          {parsed.rows.length > 0 && (
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="bg-slate-50 px-3 py-2 font-bold text-slate-700">
                Ready to import {parsed.rows.length} row(s) — showing preview:
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-slate-200 bg-white text-slate-500">
                    <tr>
                      {columns.slice(0, 6).map((c) => (
                        <th key={c.key} className="px-2.5 py-1.5">{c.key}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsed.rows.slice(0, 6).map((row, idx) => (
                      <tr key={idx}>
                        {columns.slice(0, 6).map((c) => (
                          <td key={c.key} className="px-2.5 py-1.5 text-slate-800">
                            {row[c.key] !== undefined ? String(row[c.key]) : '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {result && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-2">
              <div className="font-bold text-emerald-900">
                Import finished: {result.createdCount} created, {result.skippedCount} skipped.
              </div>
              {result.errors.length > 0 && (
                <div className="max-h-28 overflow-y-auto rounded-lg border border-amber-200 bg-white p-2 text-[11px] text-amber-900">
                  {result.errors.slice(0, 20).map((er, i) => (
                    <div key={i}>
                      Row {er.row}: {er.reason}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="button"
              disabled={submitting || parsed.rows.length === 0}
              onClick={() => void handleImport()}
              className="rounded-xl bg-indigo-600 px-5 py-2 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? 'Importing...' : `Import ${parsed.rows.length} Record(s)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
