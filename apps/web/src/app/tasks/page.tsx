'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, CheckCircle2, Circle, Trash2, Clock } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, StatusBadge, Modal, LoadingState, ErrorState } from '@/components/ui/primitives';
import { useCan } from '@/lib/permissions';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { RequirePerm } from '@/components/RequirePerm';

function TasksPageInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [status, setStatus] = useState('all');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', priority: 'HIGH', type: 'CALL', dueAt: new Date(Date.now() + 86400000).toISOString().slice(0, 10) });
  const can = useCan();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['tasks', status],
    queryFn: () => apiFetch<any>(status === 'all' ? '/tasks' : `/tasks?status=${status}`),
  });
  const tasks: any[] = data?.data || [];

  const create = useMutation({
    mutationFn: () => apiFetch('/tasks', { method: 'POST', body: JSON.stringify({ ...form, dueAt: new Date(form.dueAt).toISOString() }) }),
    onSuccess: () => { toast.success('Task created'); setOpen(false); setForm({ ...form, title: '', description: '' }); qc.invalidateQueries({ queryKey: ['tasks'] }); },
  });

  const complete = useMutation({
    mutationFn: (id: string) => apiFetch(`/tasks/${id}/complete`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks'] }),
  });

  const del = useMutation({
    mutationFn: (id: string) => apiFetch(`/tasks/${id}`, { method: 'DELETE' }),
    onSuccess: () => { toast.success('Task removed'); qc.invalidateQueries({ queryKey: ['tasks'] }); },
  });

  return (
    <DashboardShell>
      <PageHeader
        title={t('Tasks')}
        subtitle="Manage follow-up calls, demos, proposals, and customer deadlines."
        actions={can('tasks.create') ? <button type="button" onClick={() => setOpen(true)} className="zx-btn-primary"><Plus className="h-4 w-4" /> Add Task</button> : undefined}
      />
      <div className="flex gap-2 mb-4 overflow-x-auto">
        {['all', 'PENDING', 'IN_PROGRESS', 'OVERDUE', 'COMPLETED'].map((st) => (
          <button key={st} type="button" onClick={() => setStatus(st)} className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize transition ${status === st ? 'bg-[#059669] text-white' : 'border border-[var(--border-color)] bg-[var(--bg-card)] text-[var(--text-secondary)]'}`}>
            {st.toLowerCase().replace('_', ' ')}
          </button>
        ))}
      </div>

      {isLoading ? <LoadingState /> : error ? <ErrorState message={(error as Error).message} onRetry={() => refetch()} /> : (
        <div className="zx-card divide-y divide-[var(--divider-color)]">
          {tasks.length === 0 ? <p className="p-8 text-center text-sm text-[var(--text-muted)]">No tasks in this view.</p> : tasks.map((tk: any) => (
            <div key={tk.id} className="p-4 flex items-center gap-3 hover:bg-[var(--bg-secondary)]/50 transition">
              <button type="button" onClick={() => complete.mutate(tk.id)} className="text-emerald-600 shrink-0">
                {tk.status === 'COMPLETED' ? <CheckCircle2 className="h-5 w-5" /> : <Circle className="h-5 w-5 text-[var(--text-muted)]" />}
              </button>
              <div className="flex-1 min-w-0">
                <div className={`text-sm font-medium ${tk.status === 'COMPLETED' ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}>{tk.title}</div>
                <div className="text-xs text-[var(--text-muted)] flex items-center gap-3 mt-0.5">
                  <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {tk.dueAt ? new Date(tk.dueAt).toLocaleDateString() : '—'}</span>
                  <span className="capitalize">{(tk.type || '').toLowerCase()}</span>
                  {tk.relatedLabel && <span>· {tk.relatedLabel}</span>}
                </div>
              </div>
              <StatusBadge status={tk.priority} />
              <StatusBadge status={tk.status} />
              <button type="button" onClick={() => del.mutate(tk.id)} className="p-1.5 text-[var(--text-muted)] hover:text-rose-500"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Create Task">
        <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="space-y-3">
          <div><label className="text-xs font-medium">Title *</label><input required className="zx-input mt-1" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
          <div className="grid grid-cols-3 gap-2">
            <div><label className="text-xs font-medium">Priority</label><select className="zx-input mt-1" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}><option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option></select></div>
            <div><label className="text-xs font-medium">Type</label><select className="zx-input mt-1" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}><option value="CALL">Call</option><option value="EMAIL">Email</option><option value="MEETING">Meeting</option><option value="FOLLOW_UP">Follow-up</option></select></div>
            <div><label className="text-xs font-medium">Due Date</label><input type="date" className="zx-input mt-1" value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} /></div>
          </div>
          <div><label className="text-xs font-medium">{t('Description')}</label><textarea rows={3} className="zx-input mt-1" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className="zx-btn-outline">{t('Cancel')}</button>
            <button type="submit" className="zx-btn-primary">{t('Save')}</button>
          </div>
        </form>
      </Modal>
    </DashboardShell>
  );
}

export default function TasksPage() {
  return (
    <RequirePerm perm="tasks.view">
      <TasksPageInner />
    </RequirePerm>
  );
}
