'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, UsersRound, Trash2 } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, Modal, LoadingState } from '@/components/ui/primitives';
import { useCan } from '@/lib/permissions';
import { apiFetch, formatCurrency } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { RequirePerm } from '@/components/RequirePerm';

function TeamsPageInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', description: '', revenueTarget: '250000' });
  const can = useCan();

  const { data: teams = [], isLoading } = useQuery({ queryKey: ['teams'], queryFn: () => apiFetch<any[]>('/teams') });
  const create = useMutation({
    mutationFn: () => apiFetch('/teams', { method: 'POST', body: JSON.stringify({ ...form, revenueTarget: Number(form.revenueTarget) || 0 }) }),
    onSuccess: () => { toast.success('Team created'); setOpen(false); qc.invalidateQueries({ queryKey: ['teams'] }); },
  });
  const del = useMutation({
    mutationFn: (id: string) => apiFetch(`/teams/${id}`, { method: 'DELETE' }),
    onSuccess: () => { toast.success('Team deleted'); qc.invalidateQueries({ queryKey: ['teams'] }); },
  });

  return (
    <DashboardShell>
      <PageHeader title={t('Teams')} subtitle="Group sales reps into regional pods and revenue departments." actions={can('team.manage') ? <button onClick={() => setOpen(true)} className="zx-btn-primary"><Plus className="h-4 w-4" /> Create Team</button> : undefined} />
      {isLoading ? <LoadingState /> : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {teams.map((tm: any) => (
            <div key={tm.id} className="zx-card p-5 space-y-3">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <span className="h-10 w-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center"><UsersRound className="h-5 w-5" /></span>
                  <div>
                    <h3 className="font-semibold">{tm.name}</h3>
                    <p className="text-xs text-[var(--text-muted)]">{tm.category || 'Department'}</p>
                  </div>
                </div>
                <button type="button" onClick={() => del.mutate(tm.id)} className="text-[var(--text-muted)] hover:text-rose-500"><Trash2 className="h-4 w-4" /></button>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">{tm.description || 'No description provided.'}</p>
              <div className="pt-3 border-t border-[var(--divider-color)] flex justify-between text-xs">
                <span className="text-[var(--text-muted)]">Revenue Target</span>
                <span className="font-bold text-emerald-600 tabular-nums">{formatCurrency(tm.revenueTarget || 0)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Create Team">
        <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="space-y-3">
          <div><label className="text-xs font-medium">Team Name *</label><input required className="zx-input mt-1" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div><label className="text-xs font-medium">{t('Description')}</label><textarea rows={2} className="zx-input mt-1" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <div><label className="text-xs font-medium">Revenue Target ($)</label><input type="number" className="zx-input mt-1" value={form.revenueTarget} onChange={(e) => setForm({ ...form, revenueTarget: e.target.value })} /></div>
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setOpen(false)} className="zx-btn-outline">{t('Cancel')}</button><button type="submit" className="zx-btn-primary">{t('Save')}</button></div>
        </form>
      </Modal>
    </DashboardShell>
  );
}

export default function TeamsPage() {
  return (
    <RequirePerm perm="team.view">
      <TeamsPageInner />
    </RequirePerm>
  );
}
