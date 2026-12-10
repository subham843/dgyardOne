import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'DGYARDONE — Super Admin',
  description: 'Independent license and tenant administration portal',
};

export default function InstantAdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}
