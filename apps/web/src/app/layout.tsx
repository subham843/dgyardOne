import type { Metadata } from 'next';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';
import { MotionRootProvider } from '@/components/motion-primitives';
import { AuthProvider } from '@/lib/auth-context';

export const metadata: Metadata = {
  title: 'CosmoTrack ERP — Power By D.G.Yard',
  description:
    'CosmoTrack ERP (Power By D.G.Yard) — Unified Cosmetic Distribution, Billing, Inventory, Accounting & Field Operations',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.ico' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: '/apple-icon.png',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased selection:bg-indigo-600 selection:text-white">
        <MotionRootProvider>
          <AuthProvider>{children}</AuthProvider>
        </MotionRootProvider>
      </body>
    </html>
  );
}
