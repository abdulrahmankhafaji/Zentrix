'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, StatusBadge, AvatarChip, LoadingState } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { RequirePerm } from '@/components/RequirePerm';

function ActivitiesPageInner() {
  const { t } = useI18n();
  const [filter, setFilter] = useState('all');

  const { data, isLoading } = useQuery({
    queryKey: ['activities'],
    queryFn: () => apiFetch<any>('/activities'),
  });
  const items: any[] = (data?.data || []).filter((a: any) => filter === 'all' || (a.action || '').toUpperCase().includes(filter));

  return (
    <DashboardShell>
      <PageHeader
        title={t('Activities')}
        subtitle="Immutable chronological audit & activity trail across your organization."
        actions={<a href="/api/v1/activities/export" className="zx-btn-outline"><Download className="h-4 w-4" /> {t('Export')} CSV</a>}
      />

      <div className="flex flex-wrap gap-2 mb-4">
        {['all', 'LOGIN', 'CREATE', 'UPDATE', 'CONVERT', 'MOVE'].map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${filter === f ? 'bg-[#059669] text-white' : 'border border-[var(--border-color)] bg-[var(--bg-card)] text-[var(--text-secondary)]'}`}>
            {f === 'all' ? 'All Events' : f}
          </button>
        ))}
      </div>

      {isLoading ? <LoadingState /> : (
        <div className="zx-card divide-y divide-[var(--divider-color)]">
          {items.map((a: any) => (
            <div key={a.id} className="p-4 flex items-start gap-3">
              <AvatarChip name={a.actorName || 'System'} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2"><span className="text-sm font-semibold">{a.summary || a.action}</span><StatusBadge status={a.action} /></div>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">{a.actorName} ({a.actorEmail || a.actorType}) · {a.entityType}</p>
                <div className="text-[10px] text-[var(--text-muted)] mt-1">{new Date(a.createdAt).toLocaleString()}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </DashboardShell>
  );
}

export default function ActivitiesPage() {
  return (
    <RequirePerm perm="activities.view">
      <ActivitiesPageInner />
    </RequirePerm>
  );
}
