'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  suggestHsnForItem,
  type ExistingProductHsnRef,
  type HsnSuggestion,
} from '@dgyard/shared';
import { apiFetch } from '@/lib/api-client';

interface HsnAutocompleteInputProps {
  label: string;
  value: string;
  itemName: string;
  categoryName?: string | null;
  isService?: boolean;
  existingProducts?: readonly ExistingProductHsnRef[];
  placeholder?: string;
  className?: string;
  dataTallyField?: boolean;
  onChangeValue: (code: string) => void;
  onSelectSuggestion: (suggestion: HsnSuggestion) => void;
}

export function HsnAutocompleteInput({
  label,
  value,
  itemName,
  categoryName = null,
  isService = false,
  existingProducts,
  placeholder = 'Type item name to search HSN',
  className = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 pr-20 text-sm',
  dataTallyField = false,
  onChangeValue,
  onSelectSuggestion,
}: HsnAutocompleteInputProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [remoteOptions, setRemoteOptions] = useState<HsnSuggestion[] | null>(null);
  const [pickedForQuery, setPickedForQuery] = useState('');
  const lastAutoQueryRef = useRef('');

  const trimmedItem = itemName.trim();
  const trimmedCode = value.trim();

  const localOptions = useMemo(
    () =>
      suggestHsnForItem(trimmedItem, {
        categoryName,
        isService,
        hsnQuery: trimmedCode,
        existingProducts,
        limit: 8,
      }),
    [trimmedItem, categoryName, isService, trimmedCode, existingProducts],
  );

  // Merge remote API results (which also inspect full Postgres catalog) with local matches
  const options = useMemo(() => {
    const map = new Map<string, HsnSuggestion>();
    for (const item of remoteOptions ?? []) {
      map.set(item.code, item);
    }
    for (const item of localOptions) {
      const prev = map.get(item.code);
      if (!prev || item.score > prev.score) {
        map.set(item.code, item);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
  }, [localOptions, remoteOptions]);

  // Trigger inline HSN search automatically when item name changes
  useEffect(() => {
    const searchKey = `${trimmedItem}|${categoryName ?? ''}|${isService ? '1' : '0'}`;
    if (trimmedItem.length < 2 && trimmedCode.length < 2) {
      setSearching(false);
      setRemoteOptions(null);
      setOpen(false);
      return;
    }

    if (trimmedItem !== lastAutoQueryRef.current) {
      lastAutoQueryRef.current = trimmedItem;
      setPickedForQuery('');
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams();
      if (trimmedItem) params.set('q', trimmedItem);
      if (trimmedCode) params.set('hsn', trimmedCode);
      if (categoryName) params.set('category', categoryName);
      if (isService) params.set('isService', 'true');

      void apiFetch<HsnSuggestion[]>(`/masters/hsn/search?${params.toString()}`)
        .then((rows) => {
          if (cancelled) return;
          if (Array.isArray(rows)) {
            setRemoteOptions(rows);
            if (rows.length > 0 && pickedForQuery !== searchKey) {
              setOpen(true);
            }
          }
        })
        .catch(() => {
          if (!cancelled) {
            setRemoteOptions(null);
            if (localOptions.length > 0 && pickedForQuery !== searchKey) {
              setOpen(true);
            }
          }
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmedItem, trimmedCode, categoryName, isService, pickedForQuery, localOptions.length]);

  // Also open dropdown cleanly when local matches appear immediately for an unpicked item name
  useEffect(() => {
    const searchKey = `${trimmedItem}|${categoryName ?? ''}|${isService ? '1' : '0'}`;
    if (trimmedItem.length >= 2 && options.length > 0 && pickedForQuery !== searchKey && !trimmedCode) {
      setOpen(true);
    }
  }, [trimmedItem, categoryName, isService, options.length, pickedForQuery, trimmedCode]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const searchKey = `${trimmedItem}|${categoryName ?? ''}|${isService ? '1' : '0'}`;

  return (
    <div ref={containerRef} className="relative">
      <label className="block text-xs font-medium text-slate-700">{label}</label>
      <div className="relative">
        <input
          value={value}
          data-tally-field={dataTallyField ? 'true' : undefined}
          onFocus={() => {
            if (options.length > 0) setOpen(true);
          }}
          onChange={(e) => {
            onChangeValue(e.target.value);
            setOpen(true);
          }}
          placeholder={searching ? 'Searching HSN...' : placeholder}
          className={className}
        />
        {searching ? (
          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
            Searching...
          </span>
        ) : options.length > 0 ? (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100"
          >
            {options.length} HSN {open ? '▲' : '▼'}
          </button>
        ) : null}
      </div>

      {open && options.length > 0 ? (
        <div className="absolute left-0 right-0 z-40 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] font-semibold text-slate-600">
            <span>
              {trimmedItem
                ? `HSN options for "${trimmedItem}"`
                : `Matching HSN options (${options.length})`}
            </span>
            <button
              type="button"
              onClick={() => {
                setPickedForQuery(searchKey);
                setOpen(false);
              }}
              className="text-slate-400 hover:text-slate-700"
            >
              Close
            </button>
          </div>
          {options.map((opt) => {
            const isSelected = trimmedCode === opt.code;
            return (
              <button
                key={`${opt.source}-${opt.code}`}
                type="button"
                onClick={() => {
                  setPickedForQuery(searchKey);
                  setOpen(false);
                  onSelectSuggestion(opt);
                }}
                className={`flex w-full items-start justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left text-xs last:border-b-0 hover:bg-emerald-50/70 ${
                  isSelected ? 'bg-emerald-50' : 'bg-white'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-emerald-900">{opt.code}</span>
                    {opt.source === 'catalog' ? (
                      <span className="rounded bg-blue-50 px-1 py-0.5 text-[9px] font-bold text-blue-700">
                        Your Catalog
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-slate-600">{opt.description}</p>
                </div>
                <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                  {opt.gstPercent}% GST
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
