'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, StatusBadge, LoadingState } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { RequirePerm } from '@/components/RequirePerm';

function NotificationsPageInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const { data, isLoading } = useQuery({ queryKey: ['notifications'], queryFn: () => apiFetch<any>('/notifications') });
  const list: any[] = data?.data || [];
  const unread = data?.meta?.unreadCount ?? list.filter((n) => !n.isRead).length;

  const markAll = useMutation({
    mutationFn: () => apiFetch('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => { toast.success('All marked read'); qc.invalidateQueries({ queryKey: ['notifications'] }); },
  });
  const markOne = useMutation({
    mutationFn: (id: string) => apiFetch(`/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const items = list.filter((n: any) => filter === 'all' || !n.isRead);

  return (
    <DashboardShell>
      <PageHeader
        title={t('Notifications')}
        subtitle={`${unread} unread alerts across leads, pipeline moves, and billing.`}
        actions={<button type="button" onClick={() => markAll.mutate()} className="zx-btn-outline"><CheckCheck className="h-4 w-4" /> Mark All Read</button>}
      />
      <div className="flex gap-2 mb-4">
        {(['all', 'unread'] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize ${filter === f ? 'bg-[#059669] text-white' : 'border border-[var(--border-color)] bg-[var(--bg-card)] text-[var(--text-secondary)]'}`}>{f}</button>
        ))}
      </div>
      {isLoading ? <LoadingState /> : (
        <div className="zx-card divide-y divide-[var(--divider-color)]">
          {items.length === 0 ? <p className="p-8 text-center text-sm text-[var(--text-muted)]">You are all caught up!</p> : items.map((n: any) => (
            <div key={n.id} className={`p-4 flex items-start gap-3 ${!n.isRead ? 'bg-emerald-50/40 dark:bg-emerald-950/20' : ''}`}>
              <span className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${!n.isRead ? 'bg-emerald-100 text-emerald-700' : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'}`}>
                <Bell className="h-4 w-4" />
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2"><span className="text-sm font-semibold">{n.title}</span><StatusBadge status={n.category || 'INFO'} /></div>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">{n.body || n.message}</p>
                <div className="text-[10px] text-[var(--text-muted)] mt-1">{n.createdAt ? new Date(n.createdAt).toLocaleString() : ''}</div>
              </div>
              {!n.isRead && (
                <button type="button" onClick={() => markOne.mutate(n.id)} className="text-xs font-semibold text-emerald-600 hover:underline">Mark read</button>
              )}
            </div>
          ))}
        </div>
      )}
    </DashboardShell>
  );
}

export default function NotificationsPage() {
  return (
    <RequirePerm perm="notifications.view">
      <NotificationsPageInner />
    </RequirePerm>
  );
}
