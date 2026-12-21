'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, AvatarChip, StatusBadge, LoadingState, ErrorState } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { useCan } from '@/lib/permissions';
import { RequirePerm } from '@/components/RequirePerm';

function TeamMembersPageInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const can = useCan();

  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['team-members'], queryFn: () => apiFetch<any>('/team/members') });
  // Only fetched when the role can see roles, so a member without roles.view
  // does not get a 403 on a page they are allowed to open.
  const { data: roleData } = useQuery({ queryKey: ['team-roles'], queryFn: () => apiFetch<any>('/roles'), enabled: can('roles.view') });

  const members: any[] = data?.data || [];
  const roles: any[] = roleData?.roles || [];

  const updateMember = useMutation({
    mutationFn: ({ id, roleId }: any) => apiFetch(`/team/members/${id}`, { method: 'PATCH', body: JSON.stringify({ roleId }) }),
    onSuccess: () => { toast.success('Member role updated'); qc.invalidateQueries({ queryKey: ['team-members'] }); },
    onError: (e: any) => toast.error(e.message),
  });

  const filtered = members.filter((m: any) => `${m.name || ''} ${m.email || ''}`.toLowerCase().includes(search.toLowerCase()));

  return (
    <DashboardShell>
      <PageHeader
        title={t('Members')}
        subtitle="Manage organization users, roles, and active seat allocation."
        actions={can('invitations.create') ? <Link href="/team/invitations" className="zx-btn-primary"><UserPlus className="h-4 w-4" /> Invite Member</Link> : undefined}
      />
      <div className="zx-card p-4 mb-4">
        <input className="zx-input max-w-sm" placeholder="Filter by name or email..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {isLoading ? <LoadingState /> : error ? <ErrorState message={(error as Error).message} onRetry={() => refetch()} /> : (
        <div className="zx-card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-[var(--bg-main)] text-[11px] uppercase text-[var(--text-muted)] border-b border-[var(--border-color)]">
              <tr>
                <th className="px-5 py-3 text-start">{t('Name')}</th>
                <th className="px-5 py-3 text-start">Role</th>
                <th className="px-5 py-3 text-start">Teams</th>
                <th className="px-5 py-3 text-start">{t('Status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--divider-color)]">
              {filtered.map((m: any) => (
                <tr key={m.id}>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2.5">
                      <AvatarChip name={m.name} size="sm" />
                      <div>
                        <div className="font-medium">{m.name}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">{m.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <select className="zx-input w-44 py-1 text-xs" value={m.roleId} onChange={(e) => updateMember.mutate({ id: m.id, roleId: e.target.value })}>
                      {roles.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </td>
                  <td className="px-5 py-3 text-xs text-[var(--text-secondary)]">{(m.teams || []).join(', ') || '—'}</td>
                  <td className="px-5 py-3"><StatusBadge status={m.status || 'ACTIVE'} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DashboardShell>
  );
}

export default function TeamMembersPage() {
  return (
    <RequirePerm perm="team.view">
      <TeamMembersPageInner />
    </RequirePerm>
  );
}
