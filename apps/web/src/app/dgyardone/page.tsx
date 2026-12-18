'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';
import PlatformAdminPage from '@/components/platform-admin-page';
import { useAuth } from '@/lib/auth-context';

export default function DGYardOneAdminPage() {
  const { user, loading, logout, platformReturnSession, returnToPlatformAdmin } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace('/dgyardone/login');
  }, [loading, user, router]);

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-sm font-semibold text-slate-200">
        Opening D.G.Yard One Admin...
      </main>
    );
  }

  if (!user) return null;

  if (!user.isPlatformAdmin) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
        <div className="max-w-md rounded-2xl border border-rose-400/20 bg-slate-900 p-8 text-center text-slate-100">
          <h1 className="text-xl font-bold">Super Admin access required</h1>
          <p className="mt-2 text-sm text-slate-400">
            This portal is separate from the ERP workspace.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {platformReturnSession && (
              <button
                type="button"
                onClick={() => void returnToPlatformAdmin()}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white hover:bg-indigo-500"
              >
                Restore Super Admin Session
              </button>
            )}
            <button
              type="button"
              onClick={() => void logout('/dgyardone/login')}
              className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white"
            >
              Sign out
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-100">
      <header className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-[1500px] items-center justify-between px-4 py-3 sm:px-6">
          <div>
            <div className="text-sm font-black tracking-wide">DGYARDONE</div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-indigo-300">
              Independent Super Admin Portal
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <div className="text-xs font-bold">{user.fullName}</div>
              <div className="text-[10px] text-slate-400">{user.mobile}</div>
            </div>
            <button
              type="button"
              onClick={() => void logout('/dgyardone/login')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" />
              Logout
            </button>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-[1500px] p-4 sm:p-6">
        <PlatformAdminPage standalone />
      </div>
    </main>
  );
}
