'use client';

import React from 'react';
import { ErpShell } from './erp-shell';

export function ModulePlaceholder({
  title,
  phase,
  description,
}: {
  title: string;
  phase: string;
  description: string;
}) {
  return (
    <ErpShell title={title} subtitle={`Planned in ${phase}`}>
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700">
          {phase}
        </span>
        <h2 className="mt-3 text-base font-semibold text-slate-900">{title}</h2>
        <p className="mt-1 text-sm text-slate-600">{description}</p>
        <p className="mt-4 text-xs text-slate-500">
          Database tables and role permissions for this module are already provisioned in
          PostgreSQL migration 0001_init. API endpoints and UI screens will be built in {phase}.
        </p>
      </div>
    </ErpShell>
  );
}
