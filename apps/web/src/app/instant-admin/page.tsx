'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function LegacyInstantAdminRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/dgyardone');
  }, [router]);
  return null;
}
