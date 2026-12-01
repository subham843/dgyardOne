import type { Metadata } from 'next';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';
import { MotionRootProvider } from '@/components/motion-primitives';
import { AuthProvider } from '@/lib/auth-context';

export const metadata: Metadata = {
  title: 'D.G.Yard One — Cosmetic Distribution Platform',
  description:
    'D.G.Yard One — Unified Billing, Inventory, Smart Scanning, Accounting & Field Operations',
  manifest: '/manifest.webmanifest',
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
