'use client';

import React, { useState } from 'react';
import { Keyboard, X } from 'lucide-react';

const SHORTCUTS = [
  { keys: 'Ctrl + K', label: 'Quick search & jump to any screen' },
  { keys: 'Enter', label: 'Move to next field / pick highlighted item' },
  { keys: 'Alt + C', label: 'Quick create new Dealer, Supplier or Item' },
  { keys: 'Alt + E', label: 'Edit selected Dealer, Supplier or Item' },
  { keys: 'Ctrl + S', label: 'Save / Post voucher immediately' },
  { keys: 'F8 / F9', label: 'Open Sales (F8) or Purchase (F9)' },
];

export function ShortcutsHelpButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
        title="Keyboard Shortcuts"
      >
        <Keyboard className="h-3.5 w-3.5 text-indigo-500" />
        <span>Shortcuts</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Keyboard className="h-4 w-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">Keyboard Shortcuts</h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {SHORTCUTS.map((s) => (
                <div key={s.keys} className="flex items-center justify-between py-2 text-xs">
                  <span className="text-slate-600">{s.label}</span>
                  <kbd className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800">
                    {s.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
