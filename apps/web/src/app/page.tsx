'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';

export default function HomePage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    router.replace(user ? '/dashboard' : '/login');
  }, [user, loading, router]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4">
      <img
        src="/cosmotrack-logo.png"
        alt="D.G.Yard One"
        className="h-16 w-16 rounded-2xl object-cover shadow-xl shadow-indigo-500/20 animate-pulse"
      />
      <div className="text-center">
        <div className="text-lg font-extrabold tracking-tight text-slate-900">D.G.Yard One</div>
        <div className="text-[11px] font-semibold text-indigo-600">Universal Business ERP</div>
        <div className="mt-1 text-xs text-slate-500">Launching workspace...</div>
      </div>
    </div>
  );
}
