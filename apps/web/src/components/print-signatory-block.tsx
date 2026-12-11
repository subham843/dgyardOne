'use client';

import React from 'react';
import type { InvoiceBusinessProfile } from '@/lib/invoice-print';

interface PrintSignatoryBlockProps {
  business: InvoiceBusinessProfile;
  showSignature?: boolean;
  showDigitalSignature?: boolean;
  dscCertificate?: { commonName: string; serialNumber?: string } | null;
  showStamp?: boolean;
  compact?: boolean;
  dateLabel?: string;
}

export function PrintSignatoryBlock({
  business,
  showSignature = true,
  showDigitalSignature = false,
  dscCertificate = null,
  showStamp = true,
  compact = false,
  dateLabel,
}: PrintSignatoryBlockProps) {
  const companyDisplay = business.legalName || business.name || 'Authorized Company';
  const hasSigImg = Boolean(showSignature && business.signatureDataUrl);
  const hasStampImg = Boolean(showStamp && business.stampDataUrl);
  const hasDigitalSig = Boolean(showDigitalSignature && dscCertificate);
  const signerName =
    dscCertificate?.commonName?.trim() || business.signatoryName?.trim() || companyDisplay;
  const signerRole = business.signatoryDesignation?.trim() || 'Authorised Signatory';
  const signedDate = dateLabel || new Date().toLocaleDateString('en-IN');

  if (compact) {
    return (
      <div className="mt-2 border-t border-dashed border-slate-300 pt-2 text-center text-[10px]">
        <div className="font-bold text-slate-900">For {companyDisplay}</div>
        {(hasSigImg || hasStampImg) && (
          <div className="relative my-1.5 flex items-center justify-center gap-2">
            {hasStampImg && (
              <img
                src={business.stampDataUrl!}
                alt="Stamp"
                className="h-10 w-10 object-contain opacity-90 mix-blend-multiply"
              />
            )}
            {hasSigImg && (
              <img
                src={business.signatureDataUrl!}
                alt="Signature"
                className="h-8 max-w-[110px] object-contain mix-blend-multiply"
              />
            )}
          </div>
        )}
        {hasDigitalSig && (
          <div className="mx-auto my-1 inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50/70 px-2 py-0.5 text-[9px] font-semibold text-emerald-900">
            <span>✓ Digitally Signed by {signerName}</span>
          </div>
        )}
        <div className="text-[9.5px] text-slate-500">{signerRole}</div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col justify-between text-right text-xs">
      <div className="text-[11px] font-bold text-slate-800">For {companyDisplay}</div>

      <div className="relative my-2 flex min-h-[68px] items-end justify-end gap-2">
        {hasStampImg && (
          <img
            src={business.stampDataUrl!}
            alt="Company Stamp"
            className="h-16 w-16 shrink-0 object-contain opacity-90 mix-blend-multiply"
          />
        )}
        {hasSigImg && (
          <img
            src={business.signatureDataUrl!}
            alt="Authorised Signature"
            className="h-14 max-w-[170px] object-contain mix-blend-multiply"
          />
        )}
      </div>

      {hasDigitalSig && (
        <div className="ml-auto mb-1.5 inline-flex flex-col items-end rounded-lg border border-emerald-300 bg-emerald-50/70 px-2.5 py-1 text-right">
          <div className="flex items-center gap-1 text-[10px] font-bold text-emerald-800">
            <span>✓ Digitally Signed</span>
          </div>
          <div className="text-[10px] font-semibold text-slate-800">{signerName}</div>
          <div className="text-[9px] text-slate-600">
            {signerRole} &bull; {signedDate}
          </div>
        </div>
      )}

      <div className="border-t border-dashed border-slate-300 pt-1 text-[10px] font-medium text-slate-600">
        {signerRole}
      </div>
    </div>
  );
}
