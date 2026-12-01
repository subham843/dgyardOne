'use client';

import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Eye, EyeOff, Lock, User } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';

export default function LoginPage() {
  const { login } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(identifier, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#060A1F] px-4 py-10 text-white">
      {/* Animated Midnight Aurora Orbs */}
      <motion.div
        aria-hidden="true"
        animate={{ y: [0, 22, 0], x: [0, 14, 0], scale: [1, 1.06, 1] }}
        transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
        className="pointer-events-none absolute -top-28 -left-24 h-[420px] w-[420px] rounded-full bg-indigo-500/35 blur-[110px]"
      />
      <motion.div
        aria-hidden="true"
        animate={{ y: [0, -24, 0], x: [0, -18, 0], scale: [1, 1.08, 1] }}
        transition={{ duration: 11, repeat: Infinity, ease: 'easeInOut', delay: 1.5 }}
        className="pointer-events-none absolute -bottom-28 -right-24 h-[420px] w-[420px] rounded-full bg-fuchsia-500/30 blur-[115px]"
      />
      <motion.div
        aria-hidden="true"
        animate={{ opacity: [0.35, 0.6, 0.35] }}
        transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
        className="pointer-events-none absolute top-1/3 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-sky-400/20 blur-[100px]"
      />

      <div className="relative z-10 w-full max-w-[400px]">
        {/* Minimal Centered Brand Hero */}
        <motion.div
          initial={{ opacity: 0, y: -14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="mb-7 flex flex-col items-center text-center"
        >
          <div className="relative mb-3.5">
            <motion.div
              animate={{ scale: [1, 1.08, 1], opacity: [0.55, 0.9, 0.55] }}
              transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute -inset-2 rounded-[26px] border border-fuchsia-400/35 bg-purple-500/25 blur-md"
            />
            <div className="relative rounded-[22px] border border-white/30 bg-white/15 p-1 backdrop-blur-xl shadow-2xl">
              <img
                src="/cosmotrack-logo.png"
                alt="CosmoTrack ERP"
                className="h-16 w-16 rounded-[18px] object-cover"
              />
            </div>
          </div>

          <h1 className="text-2xl font-extrabold tracking-tight text-white">
            CosmoTrack ERP
          </h1>
          <span className="mt-1.5 inline-flex items-center rounded-full border border-white/15 bg-white/[0.08] px-3 py-0.5 text-[11px] font-semibold tracking-wide text-indigo-200 backdrop-blur-md">
            Power By D.G.Yard
          </span>
        </motion.div>

        {/* Frosted Glassmorphic Card */}
        <motion.div
          initial={{ opacity: 0, y: 18, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.45, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          className="relative overflow-hidden rounded-[28px] border border-white/20 bg-white/[0.08] p-6 shadow-[0_30px_90px_-15px_rgba(99,102,241,0.35)] backdrop-blur-2xl sm:p-7"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/55 to-transparent"
          />

          {error && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-4 rounded-2xl border border-rose-400/40 bg-rose-500/15 px-4 py-2.5 text-center text-xs font-semibold text-rose-100"
            >
              {error}
            </motion.div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 text-slate-300/70">
                <User className="h-4 w-4" />
              </span>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Mobile or Email"
                className="w-full rounded-2xl border border-white/15 bg-[#0A0F28]/60 py-3.5 pl-11 pr-4 text-sm font-medium text-white placeholder:text-slate-300/50 focus:border-purple-400 focus:bg-[#0F1738]/80 focus:outline-none focus:ring-2 focus:ring-purple-500/25"
              />
            </div>

            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 text-slate-300/70">
                <Lock className="h-4 w-4" />
              </span>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="w-full rounded-2xl border border-white/15 bg-[#0A0F28]/60 py-3.5 pl-11 pr-12 text-sm font-medium text-white placeholder:text-slate-300/50 focus:border-purple-400 focus:bg-[#0F1738]/80 focus:outline-none focus:ring-2 focus:ring-purple-500/25"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 flex items-center px-3.5 text-slate-300/70 hover:text-white"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <motion.button
              type="submit"
              disabled={submitting}
              whileTap={{ scale: 0.985 }}
              whileHover={{ scale: 1.01 }}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl border border-fuchsia-400/40 bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 px-4 py-3.5 text-sm font-bold text-white shadow-[0_12px_32px_-6px_rgba(139,92,246,0.55)] hover:from-indigo-500 hover:via-violet-500 hover:to-fuchsia-500 disabled:opacity-50"
            >
              <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
              {!submitting && <ArrowRight className="h-4 w-4" />}
            </motion.button>
          </form>
        </motion.div>

        <div className="mt-5 flex items-center justify-center gap-2 text-[11px] font-medium text-slate-300/60">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          <span>Secure Cloud Workspace</span>
        </div>
      </div>
    </div>
  );
}
