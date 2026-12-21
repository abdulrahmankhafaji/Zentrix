'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Building2, Search } from 'lucide-react';
import { SuperAdminShell } from '@/components/layout/super-admin-shell';
import { PageHeader, StatusBadge, LoadingState, ErrorState } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { toast } from 'sonner';

export default function SuperAdminOrganizationsPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['sa-orgs', search],
    queryFn: () => apiFetch<any>(`/super-admin/organizations?search=${encodeURIComponent(search)}`),
  });
  const orgs: any[] = data?.data || [];

  const toggleStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/super-admin/organizations/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),
    onSuccess: () => { toast.success('Organization status updated'); qc.invalidateQueries({ queryKey: ['sa-orgs'] }); },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <SuperAdminShell>
      <PageHeader title="Organizations Registry" subtitle="Inspect tenant adoption, seats, plans, and manage suspension status." />
      <div className="zx-card p-4 mb-4">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
          <input className="zx-input ps-9" placeholder="Search organizations..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {isLoading ? <LoadingState /> : error ? <ErrorState message={(error as Error).message} onRetry={() => refetch()} /> : (
        <div className="zx-card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-[var(--bg-main)] text-[11px] uppercase text-[var(--text-muted)] border-b border-[var(--border-color)]">
              <tr>
                <th className="px-5 py-3 text-start">Organization</th>
                <th className="px-5 py-3 text-start">Plan</th>
                <th className="px-5 py-3 text-center">Members</th>
                <th className="px-5 py-3 text-center">Leads</th>
                <th className="px-5 py-3 text-center">Workspaces</th>
                <th className="px-5 py-3 text-start">Status</th>
                <th className="px-5 py-3 text-end">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--divider-color)]">
              {orgs.map((o: any) => (
                <tr key={o.id}>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2.5">
                      <span className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center"><Building2 className="h-4 w-4" /></span>
                      <div><div className="font-semibold">{o.name}</div><div className="text-[11px] text-[var(--text-muted)]">/{o.slug}</div></div>
                    </div>
                  </td>
                  <td className="px-5 py-3 text-xs font-medium">{o.subscriptions?.[0]?.plan?.name || 'Starter'}</td>
                  <td className="px-5 py-3 text-center tabular-nums">{o._count?.memberships ?? 0}</td>
                  <td className="px-5 py-3 text-center tabular-nums">{o._count?.leads ?? 0}</td>
                  <td className="px-5 py-3 text-center tabular-nums">{o._count?.workspaces ?? 0}</td>
                  <td className="px-5 py-3"><StatusBadge status={o.status} /></td>
                  <td className="px-5 py-3 text-end">
                    <button
                      type="button"
                      onClick={() => toggleStatus.mutate({ id: o.id, status: o.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' })}
                      className={`text-xs font-semibold px-3 py-1 rounded-lg border transition ${
                        o.status === 'ACTIVE' ? 'border-rose-200 text-rose-600 hover:bg-rose-50' : 'border-emerald-200 text-emerald-600 hover:bg-emerald-50'
                      }`}
                    >
                      {o.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SuperAdminShell>
  );
}
