'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { focusNextTallyField } from '@/lib/tally-keyboard';

export interface TallyOption {
  value: string;
  label: string;
  sublabel?: string;
  keywords?: string;
}

interface TallyComboboxProps {
  options: TallyOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  required?: boolean;
  onQuickCreate?: (initialQuery: string) => void;
  onQuickEdit?: (selectedValue: string) => void;
  createLabel?: string;
  autoAdvanceOnSelect?: boolean;
  resetOnSelect?: boolean;
}

export function TallyCombobox({
  options,
  value,
  onChange,
  placeholder = 'Type to search...',
  className = '',
  required = false,
  onQuickCreate,
  onQuickEdit,
  createLabel = 'Create New',
  autoAdvanceOnSelect = true,
  resetOnSelect = false,
}: TallyComboboxProps) {
  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value],
  );

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(selectedOption?.label ?? '');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery(selectedOption?.label ?? '');
    }
  }, [selectedOption, open]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setQuery(selectedOption?.label ?? '');
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [selectedOption]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || (selectedOption && q === selectedOption.label.toLowerCase())) {
      return options.slice(0, 60);
    }
    return options
      .filter((o) => {
        const hay = `${o.label} ${o.sublabel ?? ''} ${o.keywords ?? ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 60);
  }, [options, query, selectedOption]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [filtered.length, query]);

  function selectOption(opt: TallyOption) {
    onChange(opt.value);
    if (resetOnSelect) {
      setQuery('');
      setOpen(false);
      setTimeout(() => inputRef.current?.focus(), 0);
      return;
    }
    setQuery(opt.label);
    setOpen(false);
    if (autoAdvanceOnSelect) {
      setTimeout(() => focusNextTallyField(inputRef.current), 0);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.altKey && e.key.toLowerCase() === 'c' && onQuickCreate) {
      e.preventDefault();
      setOpen(false);
      onQuickCreate(query.trim());
      return;
    }
    if ((e.altKey || e.ctrlKey) && e.key.toLowerCase() === 'e' && value && onQuickEdit) {
      e.preventDefault();
      setOpen(false);
      onQuickEdit(value);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setHighlightIdx((i) => Math.min(filtered.length - 1, i + 1));
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (open) {
        setHighlightIdx((i) => Math.max(0, i - 1));
      }
      return;
    }

    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setQuery(selectedOption?.label ?? '');
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (open && filtered.length > 0) {
        selectOption(filtered[highlightIdx] ?? filtered[0]);
      } else if (!open && value && autoAdvanceOnSelect) {
        focusNextTallyField(inputRef.current);
      } else if (!open) {
        setOpen(true);
      }
    }
  }

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          data-tally-field="true"
          data-tally-combobox="true"
          required={required && !value}
          value={query}
          placeholder={placeholder}
          onFocus={() => {
            setOpen(true);
            inputRef.current?.select();
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
            if (!e.target.value) onChange('');
          }}
          onKeyDown={handleKeyDown}
          className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 pr-12 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
        />

        <div className="absolute right-1 flex items-center gap-0.5">
          {value && onQuickEdit && (
            <button
              type="button"
              tabIndex={-1}
              title="Edit selected (Alt+E)"
              onClick={() => onQuickEdit(value)}
              className="rounded px-1 py-0.5 text-[10px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-blue-700"
            >
              Edit
            </button>
          )}
          {onQuickCreate && (
            <button
              type="button"
              tabIndex={-1}
              title={`${createLabel} (Alt+C)`}
              onClick={() => onQuickCreate(query.trim())}
              className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100"
            >
              +New
            </button>
          )}
        </div>
      </div>

      {open && (
        <div className="absolute left-0 right-0 z-40 mt-1 max-h-60 overflow-y-auto rounded-lg border border-slate-300 bg-white shadow-lg">
          {filtered.length === 0 ? (
            <div className="px-3 py-2 text-xs text-slate-500">
              No matches found.
              {onQuickCreate && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setOpen(false);
                    onQuickCreate(query.trim());
                  }}
                  className="ml-2 font-semibold text-blue-600 hover:underline"
                >
                  + {createLabel} (Alt+C)
                </button>
              )}
            </div>
          ) : (
            filtered.map((opt, idx) => (
              <button
                key={opt.value}
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectOption(opt);
                }}
                onMouseEnter={() => setHighlightIdx(idx)}
                className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs ${
                  idx === highlightIdx
                    ? 'bg-blue-600 text-white'
                    : opt.value === value
                      ? 'bg-blue-50 text-blue-900'
                      : 'text-slate-800 hover:bg-slate-100'
                }`}
              >
                <span className="font-medium truncate">{opt.label}</span>
                {opt.sublabel && (
                  <span
                    className={`ml-2 shrink-0 text-[11px] ${
                      idx === highlightIdx ? 'text-blue-100' : 'text-slate-500'
                    }`}
                  >
                    {opt.sublabel}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
