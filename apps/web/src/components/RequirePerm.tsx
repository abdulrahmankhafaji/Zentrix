'use client';

import React from 'react';
import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';
import { useCan } from '@/lib/permissions';

/**
 * Keeps a page that the signed-in role cannot use from firing its requests and
 * showing raw 403 errors. The API is still the authority: this only decides what
 * the interface bothers to load.
 */
export function RequirePerm({ perm, children }: { perm: string; children: React.ReactNode }) {
  const can = useCan();
  if (can(perm)) return <>{children}</>;
  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="zx-card max-w-md w-full p-8 text-center">
        <ShieldAlert className="h-8 w-8 text-amber-500 mx-auto mb-3" />
        <h1 className="text-lg font-semibold mb-1">You do not have access to this section</h1>
        <p className="text-sm text-[var(--text-secondary)] mb-5">
          Your role does not include this permission. Ask an administrator if you need it.
        </p>
        <Link href="/dashboard" className="zx-btn-primary inline-flex">Back to dashboard</Link>
      </div>
    </div>
  );
}
