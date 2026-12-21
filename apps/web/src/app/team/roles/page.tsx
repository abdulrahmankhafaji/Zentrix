'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Shield, Check } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, LoadingState } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { RequirePerm } from '@/components/RequirePerm';

function RolesPermissionsPageInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({ queryKey: ['team-roles'], queryFn: () => apiFetch<any>('/roles') });
  const roles: any[] = data?.roles || [];
  const allPerms: any[] = data?.permissions || [];
  const active = roles.find((r: any) => r.id === selectedId) || roles[0];

  const togglePerm = useMutation({
    mutationFn: ({ roleId, permissionKeys }: { roleId: string; permissionKeys: string[] }) =>
      apiFetch(`/roles/${roleId}`, { method: 'PATCH', body: JSON.stringify({ permissionKeys }) }),
    onSuccess: () => { toast.success('Permissions saved'); qc.invalidateQueries({ queryKey: ['team-roles'] }); },
    onError: (e: any) => toast.error(e.message),
  });

  const handleToggle = (key: string) => {
    if (!active) return;
    if (active.slug === 'owner') return toast.info('Owner retains full access.');
    const cur: string[] = active.permissionKeys || [];
    const next = cur.includes(key) ? cur.filter((p) => p !== key) : [...cur, key];
    togglePerm.mutate({ roleId: active.id, permissionKeys: next });
  };

  return (
    <DashboardShell>
      <PageHeader title={t('Roles & Permissions')} subtitle="Backend-enforced RBAC matrix protecting every API endpoint." />
      {isLoading ? <LoadingState /> : (
        <div className="grid lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 zx-card p-3 space-y-1.5 h-fit">
            {roles.map((r: any) => (
              <button key={r.id} type="button" onClick={() => setSelectedId(r.id)} className={`w-full text-start rounded-xl px-4 py-3 transition flex items-center justify-between ${active?.id === r.id ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-200' : 'hover:bg-[var(--bg-secondary)]'}`}>
                <div className="flex items-center gap-2.5"><Shield className="h-4 w-4 text-emerald-600" /><div><div className="text-sm font-semibold">{r.name}</div><div className="text-[11px] opacity-75">{r.userCount ?? 0} users · {r.slug}</div></div></div>
                <span className="text-[11px] font-bold">{r.permissionKeys?.length || 0}</span>
              </button>
            ))}
          </div>

          <div className="lg:col-span-8 zx-card p-6">
            <h2 className="text-base font-bold mb-1">{active?.name} Permissions</h2>
            <p className="text-xs text-[var(--text-secondary)] mb-4">Click any permission badge to grant or revoke backend access.</p>
            <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {allPerms.map((p: any) => {
                const granted = (active?.permissionKeys || []).includes(p.key);
                return (
                  <button key={p.key} type="button" onClick={() => handleToggle(p.key)} className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium transition ${granted ? 'border-emerald-500/50 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200' : 'border-[var(--border-color)] text-[var(--text-muted)]'}`}>
                    <span className="truncate">{p.key}</span>
                    {granted && <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </DashboardShell>
  );
}

export default function RolesPermissionsPage() {
  return (
    <RequirePerm perm="roles.view">
      <RolesPermissionsPageInner />
    </RequirePerm>
  );
}
