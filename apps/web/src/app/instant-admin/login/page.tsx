'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function LegacyInstantAdminLoginRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/dgyardone/login');
  }, [router]);
  return null;
}
