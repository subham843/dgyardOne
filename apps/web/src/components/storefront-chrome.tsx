'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, Menu, Sparkles, X } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { withBasePath } from '@/lib/base-path';

export function StorefrontHeader({
  onStartTrial,
}: {
  onStartTrial?: () => void;
}) {
  const { user } = useAuth();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  const isActive = (href: string) =>
    pathname === href || pathname === `${href}/`;

  const navLinks = [
    { label: 'Industries', href: '/#industries' },
    { label: 'Pricing', href: '/#pricing' },
    { label: 'Downloads', href: '/#downloads' },
    { label: 'Track Order', href: '/orders/track', path: '/orders/track' },
    { label: 'Activate', href: '/activate', path: '/activate' },
  ];

  return (
    <>
      {onStartTrial && (
        <div className="bg-[#1D1D1F] px-4 py-2 text-center text-[12px] font-medium text-slate-200 print:hidden">
          <span>Works offline on Windows PC, online on Web, and on Android.</span>
          <button
            type="button"
            onClick={onStartTrial}
            className="ml-2.5 inline-flex items-center gap-1 rounded-full bg-white px-3 py-0.5 text-[11px] font-semibold text-slate-900 transition hover:bg-slate-100"
          >
            <Sparkles className="h-3 w-3 text-indigo-600" />
            Try Free for 7 Days
          </button>
        </div>
      )}

      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 print:hidden">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <img
              src={withBasePath('/dgyard-one-logo.png')}
              alt="D.G.Yard One"
              className="h-8 w-8 rounded-xl object-cover shadow-sm"
            />
            <span className="text-[15px] font-bold tracking-tight text-[#1D1D1F]">
              D.G.Yard One
            </span>
          </Link>

          <nav className="hidden items-center gap-7 text-[13px] font-medium text-slate-600 md:flex">
            {navLinks.map((item) => {
              const active = item.path ? isActive(item.path) : false;
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className={`transition-colors ${
                    active ? 'font-semibold text-[#1D1D1F]' : 'hover:text-[#1D1D1F]'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden items-center gap-2.5 md:flex">
            <Link
              href={user ? '/dashboard' : '/login'}
              className="rounded-full px-3.5 py-1.5 text-[13px] font-medium text-slate-700 transition hover:bg-slate-100 hover:text-[#1D1D1F]"
            >
              {user ? 'Open App' : 'Sign In'}
            </Link>
            <Link
              href="/purchase"
              className={`inline-flex items-center gap-1 rounded-full px-4 py-1.5 text-[13px] font-semibold transition ${
                isActive('/purchase')
                  ? 'bg-indigo-600 text-white'
                  : 'bg-[#1D1D1F] text-white hover:bg-slate-800'
              }`}
            >
              Buy Software <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((p) => !p)}
            className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-700 md:hidden"
            aria-label="Toggle Menu"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {menuOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-4 text-sm font-medium md:hidden">
            <div className="space-y-3">
              {navLinks.map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className="block text-slate-700 hover:text-[#1D1D1F]"
                >
                  {item.label}
                </Link>
              ))}
              <div className="flex gap-2 pt-2">
                <Link
                  href={user ? '/dashboard' : '/login'}
                  onClick={() => setMenuOpen(false)}
                  className="flex-1 rounded-full border border-slate-300 py-2 text-center text-xs font-semibold text-slate-800"
                >
                  {user ? 'Open App' : 'Sign In'}
                </Link>
                <Link
                  href="/purchase"
                  onClick={() => setMenuOpen(false)}
                  className="flex-1 rounded-full bg-[#1D1D1F] py-2 text-center text-xs font-semibold text-white"
                >
                  Buy Software
                </Link>
              </div>
            </div>
          </div>
        )}
      </header>
    </>
  );
}

export function StorefrontFooter() {
  return (
    <footer className="border-t border-slate-200/80 bg-[#F5F5F7] px-4 py-8 text-xs text-slate-500 print:hidden sm:px-6">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <img src={withBasePath('/dgyard-one-logo.png')} alt="D.G.Yard One" className="h-6 w-6 rounded-lg object-cover" />
          <span className="font-semibold text-[#1D1D1F]">D.G.Yard One</span>
          <span className="text-slate-400">·</span>
          <span>Simple Billing, Stock &amp; Accounts</span>
        </div>
        <div className="flex flex-wrap gap-5 font-medium text-slate-600">
          <Link href="/#pricing" className="hover:text-[#1D1D1F]">Pricing</Link>
          <Link href="/#downloads" className="hover:text-[#1D1D1F]">Download Apps</Link>
          <Link href="/purchase" className="hover:text-[#1D1D1F]">Buy Software</Link>
          <Link href="/activate" className="hover:text-[#1D1D1F]">Activate Key</Link>
          <Link href="/orders/track" className="hover:text-[#1D1D1F]">Track Order</Link>
          <Link href="/privacy" className="hover:text-[#1D1D1F]">Privacy Policy</Link>
          <Link href="/login" className="hover:text-[#1D1D1F]">Customer Login</Link>
          <Link href="/portal" className="hover:text-[#1D1D1F]">License Portal</Link>
        </div>
      </div>
    </footer>
  );
}
