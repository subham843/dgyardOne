'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Sparkles } from 'lucide-react';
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
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-500 text-white shadow-xl shadow-indigo-500/25 animate-pulse">
        <Sparkles className="h-7 w-7" />
      </div>
      <div className="text-center">
        <div className="text-base font-bold tracking-tight text-slate-900">D.G.Yard One</div>
        <div className="mt-0.5 text-xs text-slate-500">Launching workspace...</div>
      </div>
    </div>
  );
}
