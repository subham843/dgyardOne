'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, RefreshCw, ShieldCheck, Usb, X } from 'lucide-react';
import type { DesktopDscCertificate } from '@/types/desktop';
import type { InvoicePagePreset } from '@/lib/invoice-print';

const DSC_PREF_KEY = 'dgyard_default_dsc_thumbprint_v1';

interface UsbDscSignButtonProps {
  defaultFilename: string;
  reason: string;
  location?: string;
  preset: InvoicePagePreset;
  customWidthMm: number;
  customHeightMm: number;
  landscape: boolean;
  onBeforeDscSign?: (cert: DesktopDscCertificate) => void;
  onAfterDscSign?: () => void;
}

export function UsbDscSignButton({
  defaultFilename,
  reason,
  location,
  preset,
  customWidthMm,
  customHeightMm,
  landscape,
  onBeforeDscSign,
  onAfterDscSign,
}: UsbDscSignButtonProps) {
  const [isDesktopDsc, setIsDesktopDsc] = useState(false);
  const [open, setOpen] = useState(false);
  const [loadingCerts, setLoadingCerts] = useState(false);
  const [certs, setCerts] = useState<DesktopDscCertificate[]>([]);
  const [selectedThumb, setSelectedThumb] = useState('');
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedPath, setSavedPath] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsDesktopDsc(Boolean(window.dgyardDesktop?.dsc));
    try {
      const saved = localStorage.getItem(DSC_PREF_KEY);
      if (saved) setSelectedThumb(saved);
    } catch {
      // ignore
    }
  }, []);

  async function refreshCertificates() {
    const dsc = typeof window !== 'undefined' ? window.dgyardDesktop?.dsc : undefined;
    if (!dsc) return;
    setLoadingCerts(true);
    setError(null);
    try {
      const res = await dsc.listCerts();
      if (res.error) setError(res.error);
      const list = Array.isArray(res.certificates) ? res.certificates : [];
      setCerts(list);
      if (list.length > 0 && !list.some((c) => c.thumbprint === selectedThumb)) {
        setSelectedThumb(list[0].thumbprint);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan Windows USB DSC tokens');
    } finally {
      setLoadingCerts(false);
    }
  }

  function handleOpen() {
    setSavedPath(null);
    setError(null);
    setOpen(true);
    if (isDesktopDsc) {
      void refreshCertificates();
    }
  }

  async function handleSignPdf() {
    const dsc = window.dgyardDesktop?.dsc;
    if (!dsc || !selectedThumb) return;
    setSigning(true);
    setError(null);
    setSavedPath(null);
    try {
      try {
        localStorage.setItem(DSC_PREF_KEY, selectedThumb);
      } catch {
        // ignore
      }
      const chosen = certs.find((c) => c.thumbprint === selectedThumb);
      if (chosen) {
        onBeforeDscSign?.(chosen);
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        });
      }
      const res = await dsc.exportSignedPdf({
        defaultFilename,
        thumbprint: selectedThumb,
        signerName: chosen?.commonName,
        reason,
        location: location || 'India',
        preset,
        customWidthMm,
        customHeightMm,
        landscape,
      });
      if (res.canceled) return;
      if (!res.ok) {
        setError(res.error || 'USB Token PDF signing failed');
        return;
      }
      setSavedPath(res.filePath || 'Saved signed PDF cleanly');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'USB Token signing failed');
    } finally {
      onAfterDscSign?.();
      setSigning(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
        title="Sign PDF using Windows USB DSC Hardware Token (ePass2003 / ProxKey / mToken)"
      >
        <Usb className="h-3.5 w-3.5" />
        USB DSC Sign PDF
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm print:hidden">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  USB DSC Token PDF Signing
                </h3>
                <p className="text-xs text-slate-500">
                  PKCS#7 SHA-256 cryptographic PDF signature via plugged-in USB Token (ePass2003, ProxKey, mToken)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!isDesktopDsc ? (
              <div className="space-y-3 text-xs">
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-900 leading-relaxed">
                  <strong>Windows Desktop App Required:</strong> Chrome/Edge browsers block web pages
                  from directly accessing physical USB smart-card tokens for security.
                  <br />
                  <br />
                  To digitally sign PDFs with your USB Token (<strong>ePass2003 / ProxKey / mToken</strong>),
                  plug your USB Token into your Windows PC and click <strong>USB DSC Sign PDF</strong>{' '}
                  inside the <strong>D.G.Yard One Desktop (.exe)</strong> app!
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="rounded-xl bg-slate-900 px-4 py-2 font-bold text-white"
                  >
                    Got It
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700">
                    Detected Certificates (Windows Personal Store)
                  </span>
                  <button
                    type="button"
                    disabled={loadingCerts}
                    onClick={() => void refreshCertificates()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingCerts ? 'animate-spin' : ''}`} />
                    Scan USB Token
                  </button>
                </div>

                {error && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700">
                    {error}
                  </div>
                )}

                {savedPath && (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-800">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <div className="min-w-0">
                      <div className="font-bold">Digitally Signed PDF Saved!</div>
                      <div className="mt-0.5 break-all font-mono text-[10px]">{savedPath}</div>
                    </div>
                  </div>
                )}

                {loadingCerts ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-slate-500">
                    Scanning USB DSC Tokens &amp; Windows Certificate Store...
                  </div>
                ) : certs.length === 0 ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
                    No valid signing certificate found in Windows Certificate Store. Plug in your
                    USB DSC Token, ensure its driver (ePass2003 / WD ProxKey) is installed, and
                    click <strong>Scan USB Token</strong>.
                  </div>
                ) : (
                  <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                    {certs.map((c) => {
                      const active = c.thumbprint === selectedThumb;
                      return (
                        <button
                          key={c.thumbprint}
                          type="button"
                          onClick={() => setSelectedThumb(c.thumbprint)}
                          className={`w-full rounded-xl border p-3 text-left transition ${
                            active
                              ? 'border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/20'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900">{c.commonName}</span>
                            {c.isHardwareToken ? (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                USB Token
                              </span>
                            ) : (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                System Cert
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-600">
                            Issuer: {c.issuer} &bull; Valid till{' '}
                            {new Date(c.validTo).toLocaleDateString('en-IN')}
                          </div>
                          {c.providerName && (
                            <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                              CSP: {c.providerName}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <span className="text-[10.5px] text-slate-500">
                    Token driver will prompt for your USB PIN when signing.
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setOpen(false)}
                      className="rounded-xl border border-slate-300 px-3.5 py-2 font-semibold text-slate-700"
                    >
                      Close
                    </button>
                    <button
                      type="button"
                      disabled={signing || !selectedThumb}
                      onClick={() => void handleSignPdf()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      {signing ? 'Signing PDF...' : 'Sign & Save PDF'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
