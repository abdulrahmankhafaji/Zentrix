'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowRight, Building2, ShieldCheck } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { toast } from 'sonner';

function AcceptInvitationInner() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get('token') || '';
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['invite-lookup', token],
    queryFn: () => apiFetch<any>(`/invitations/lookup/${encodeURIComponent(token)}`),
    enabled: Boolean(token),
    retry: false,
  });

  const accept = useMutation({
    mutationFn: () => apiFetch<any>('/invitations/accept', {
      method: 'POST',
      body: JSON.stringify({ token, firstName, lastName, password }),
    }),
    onSuccess: (res) => {
      toast.success('Invitation accepted');
      router.push(res.redirectTo || '/dashboard');
    },
    onError: (e: any) => toast.error(e.message),
  });

  useEffect(() => {
    if (!token) toast.error('This link is missing its invitation token');
  }, [token]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-main)] px-4">
      <div className="w-full max-w-md zx-card p-8">
        <div className="flex items-center gap-2 text-emerald-700 font-bold text-lg">ZENTRIX</div>

        {!token && <p className="mt-6 text-sm text-rose-600">This invitation link is incomplete.</p>}
        {isLoading && <p className="mt-6 text-sm text-[var(--text-secondary)]">Checking your invitation…</p>}
        {error && (
          <div className="mt-6 text-sm text-rose-600">
            {(error as Error).message}
            <div className="mt-4 text-xs text-[var(--text-muted)]">
              Ask an administrator to send you a new invitation. <Link href="/login" className="underline">Back to sign in</Link>
            </div>
          </div>
        )}

        {data && (
          <>
            <h1 className="mt-5 text-xl font-bold text-[var(--text-primary)]">Join {data.organizationName}</h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {data.invitedByName} invited <strong>{data.email}</strong> as <strong>{data.roleName}</strong>.
            </p>
            <div className="mt-3 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
              <Building2 className="h-3.5 w-3.5" /> {data.organizationName}
              <ShieldCheck className="h-3.5 w-3.5 ms-2" /> {data.roleName}
            </div>

            <form onSubmit={(e) => { e.preventDefault(); accept.mutate(); }} className="mt-6 space-y-3">
              {!data.hasExistingAccount && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-[var(--text-secondary)]">First name</label>
                    <input required className="zx-input mt-1" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-[var(--text-secondary)]">Last name</label>
                    <input required className="zx-input mt-1" value={lastName} onChange={(e) => setLastName(e.target.value)} />
                  </div>
                </div>
              )}
              <div>
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  {data.hasExistingAccount ? 'Your existing password' : 'Choose a password (min 8 characters)'}
                </label>
                <input
                  required
                  type="password"
                  minLength={8}
                  className="zx-input mt-1"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                {data.hasExistingAccount && (
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    An account already exists for this email. Enter its password to join {data.organizationName}.
                  </p>
                )}
              </div>
              <button type="submit" disabled={accept.isPending} className="zx-btn-primary w-full justify-center">
                Accept invitation <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

export default function AcceptInvitationPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen flex items-center justify-center text-sm">Loading…</div>}>
      <AcceptInvitationInner />
    </React.Suspense>
  );
}
