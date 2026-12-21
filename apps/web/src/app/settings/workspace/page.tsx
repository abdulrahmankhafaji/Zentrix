'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Layers } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, Modal, LoadingState } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { RequirePerm } from '@/components/RequirePerm';

function WorkspaceSettingsPageInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', slug: '', description: '' });

  const { data: workspaces = [], isLoading } = useQuery({ queryKey: ['workspaces'], queryFn: () => apiFetch<any[]>('/workspaces') });

  const create = useMutation({
    mutationFn: () => apiFetch('/workspaces', { method: 'POST', body: JSON.stringify(form) }),
    onSuccess: () => { toast.success('Workspace created'); setOpen(false); setForm({ name: '', slug: '', description: '' }); qc.invalidateQueries({ queryKey: ['workspaces'] }); },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <DashboardShell>
      <PageHeader title={t('Workspace Settings')} subtitle="Create and configure regional sales hubs and operational workspaces." actions={<button onClick={() => setOpen(true)} className="zx-btn-primary"><Plus className="h-4 w-4" /> New Workspace</button>} />
      {isLoading ? <LoadingState /> : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {workspaces.map((ws: any) => (
            <div key={ws.id} className="zx-card p-5 space-y-2">
              <div className="flex items-center gap-3">
                <span className="h-10 w-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center"><Layers className="h-5 w-5" /></span>
                <div>
                  <h3 className="font-semibold">{ws.name}</h3>
                  <p className="text-[11px] font-mono text-[var(--text-muted)]">/{ws.slug}</p>
                </div>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">{ws.description || 'Default operational workspace.'}</p>
            </div>
          ))}
        </div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Create Workspace">
        <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="space-y-3">
          <div><label className="text-xs font-medium">Name *</label><input required className="zx-input mt-1" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value, slug: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-') })} /></div>
          <div><label className="text-xs font-medium">Slug *</label><input required className="zx-input mt-1" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} /></div>
          <div><label className="text-xs font-medium">{t('Description')}</label><textarea rows={2} className="zx-input mt-1" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setOpen(false)} className="zx-btn-outline">{t('Cancel')}</button><button type="submit" className="zx-btn-primary">{t('Save')}</button></div>
        </form>
      </Modal>
    </DashboardShell>
  );
}

export default function WorkspaceSettingsPage() {
  return (
    <RequirePerm perm="workspace.view">
      <WorkspaceSettingsPageInner />
    </RequirePerm>
  );
}
