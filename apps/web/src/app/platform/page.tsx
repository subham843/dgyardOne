'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function PlatformRoute() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/dgyardone');
  }, [router]);

  return null;
}
