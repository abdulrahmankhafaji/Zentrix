'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DndContext, DragEndEvent, PointerSensor, useSensor, useSensors,
  useDraggable, useDroppable,
} from '@dnd-kit/core';
import { Plus, LayoutGrid, List, Calendar, GripVertical, Download } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, Modal, LoadingState, ErrorState, StatusBadge } from '@/components/ui/primitives';
import { useCan } from '@/lib/permissions';
import { apiFetch, formatCurrency } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { RequirePerm } from '@/components/RequirePerm';

function DealCard({ deal }: { deal: any }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: deal.id });
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined;
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] p-3.5 shadow-card transition ${
        isDragging ? 'opacity-60 ring-2 ring-emerald-500 z-50' : 'hover:border-emerald-500/40'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <Link href={`/deals/${deal.id}`} className="text-sm font-semibold text-[var(--text-primary)] hover:text-emerald-600 leading-snug">
          {deal.name}
        </Link>
        <button type="button" {...listeners} {...attributes} className="cursor-grab text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5" aria-label="Drag deal">
          <GripVertical className="h-4 w-4" />
        </button>
      </div>
      <div className="text-xs text-[var(--text-muted)] mt-1 truncate">{deal.company?.name || 'Direct Account'}</div>
      <div className="mt-3 flex items-center justify-between">
        <span className="text-sm font-bold text-emerald-600 tabular-nums">{formatCurrency(deal.value)}</span>
        <StatusBadge status={deal.priority} />
      </div>
      <div className="mt-2.5 flex items-center justify-between text-[10px] text-[var(--text-muted)] pt-2 border-t border-[var(--divider-color)]">
        <span className="inline-flex items-center gap-1">
          <Calendar className="h-3 w-3" />
          {deal.expectedCloseDate ? new Date(deal.expectedCloseDate).toLocaleDateString() : 'TBD'}
        </span>
        <span className="font-medium">{deal.probability}%</span>
      </div>
    </div>
  );
}

function StageColumn({ stage, deals, onQuickAdd }: { stage: any; deals: any[]; onQuickAdd: (stageId: string) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const total = deals.reduce((s, d) => s + Number(d.value || 0), 0);

  return (
    <div
      ref={setNodeRef}
      className={`w-[264px] shrink-0 rounded-xl border transition flex flex-col max-h-[calc(100vh-250px)] ${
        isOver ? 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/30' : 'border-[var(--border-color)] bg-[var(--bg-main)]'
      }`}
    >
      <div className="p-3 rounded-t-xl flex items-center justify-between text-white" style={{ backgroundColor: stage.color || '#059669' }}>
        <div className="min-w-0">
          <div className="text-xs font-bold truncate">{stage.name} ({deals.length})</div>
          <div className="text-[11px] opacity-90 tabular-nums">{formatCurrency(total)}</div>
        </div>
        <button type="button" onClick={() => onQuickAdd(stage.id)} className="h-6 w-6 rounded-md bg-white/20 hover:bg-white/30 flex items-center justify-center">
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="p-2.5 space-y-2.5 overflow-y-auto flex-1">
        {deals.length === 0 ? (
          <div className="py-8 text-center text-[11px] text-[var(--text-muted)] border border-dashed border-[var(--border-color)] rounded-lg">
            Drop deal here
          </div>
        ) : (
          deals.map((d) => <DealCard key={d.id} deal={d} />)
        )}
      </div>
    </div>
  );
}

function PipelinePageInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [view, setView] = useState<'board' | 'list'>('board');
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: '', value: '25000', priority: 'HIGH', stageId: '', expectedCloseDate: '' });
  const can = useCan();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['deals-board'],
    queryFn: () => apiFetch<any>('/deals'),
  });

  const stages: any[] = data?.pipeline?.stages || [];
  const deals: any[] = data?.data || [];

  const moveDeal = useMutation({
    mutationFn: ({ dealId, stageId }: { dealId: string; stageId: string }) =>
      apiFetch(`/deals/${dealId}/move-stage`, { method: 'POST', body: JSON.stringify({ stageId }) }),
    onSuccess: () => {
      toast.success('Deal moved');
      qc.invalidateQueries({ queryKey: ['deals-board'] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const createDeal = useMutation({
    mutationFn: () => apiFetch('/deals', {
      method: 'POST',
      body: JSON.stringify({
        pipelineId: data?.pipeline?.id,
        stageId: form.stageId || stages[0]?.id,
        name: form.name,
        value: Number(form.value) || 0,
        priority: form.priority,
        expectedCloseDate: form.expectedCloseDate || undefined,
      }),
    }),
    onSuccess: () => {
      toast.success('Deal added to pipeline');
      setShowAdd(false);
      setForm({ name: '', value: '25000', priority: 'HIGH', stageId: '', expectedCloseDate: '' });
      qc.invalidateQueries({ queryKey: ['deals-board'] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const handleDragEnd = (event: DragEndEvent) => {
    const dealId = String(event.active.id);
    const overStageId = event.over ? String(event.over.id) : null;
    if (!overStageId) return;
    const current = deals.find((d: any) => d.id === dealId);
    if (!current || current.stageId === overStageId) return;
    moveDeal.mutate({ dealId, stageId: overStageId });
  };

  return (
    <DashboardShell>
      <PageHeader
        title={t('Sales Pipeline')}
        subtitle={data?.metrics ? `Total Pipeline: ${formatCurrency(data.metrics.totalPipelineValue)} · Active Deals: ${data.metrics.activeDeals} · Won: ${data.metrics.wonDeals}` : 'Track opportunities from New Lead to Closed Won.'}
        actions={
          <>
            <a href="/api/v1/deals/export" className="zx-btn-outline text-xs"><Download className="h-3.5 w-3.5" /> {t('Export')}</a>
            <div className="inline-flex rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] p-0.5">
              <button type="button" onClick={() => setView('board')} className={`px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1 ${view === 'board' ? 'bg-emerald-50 text-emerald-700' : 'text-[var(--text-secondary)]'}`}>
                <LayoutGrid className="h-3.5 w-3.5" /> Board
              </button>
              <button type="button" onClick={() => setView('list')} className={`px-2.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1 ${view === 'list' ? 'bg-emerald-50 text-emerald-700' : 'text-[var(--text-secondary)]'}`}>
                <List className="h-3.5 w-3.5" /> List
              </button>
            </div>
            {can('deals.create') && <button type="button" onClick={() => { setForm({ ...form, stageId: stages[0]?.id || '' }); setShowAdd(true); }} className="zx-btn-primary">
              <Plus className="h-4 w-4" /> Add Deal
            </button>}
          </>
        }
      />

      {isLoading ? <LoadingState /> : error ? <ErrorState message={(error as Error).message} onRetry={() => refetch()} /> : view === 'board' ? (
        <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
          <div className="flex gap-3.5 overflow-x-auto pb-4">
            {stages.map((stage: any) => (
              <StageColumn
                key={stage.id}
                stage={stage}
                deals={deals.filter((d: any) => d.stageId === stage.id)}
                onQuickAdd={(stageId) => { setForm({ ...form, stageId }); setShowAdd(true); }}
              />
            ))}
          </div>
        </DndContext>
      ) : (
        <div className="zx-card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-[var(--bg-main)] text-[11px] uppercase text-[var(--text-muted)] border-b border-[var(--border-color)]">
              <tr>
                <th className="px-4 py-3 text-start">Deal</th>
                <th className="px-4 py-3 text-start">{t('Company')}</th>
                <th className="px-4 py-3 text-start">Stage</th>
                <th className="px-4 py-3 text-end">{t('Value')}</th>
                <th className="px-4 py-3 text-center">Prob.</th>
                <th className="px-4 py-3 text-start">{t('Priority')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--divider-color)]">
              {deals.map((d: any) => (
                <tr key={d.id} className="hover:bg-[var(--bg-secondary)]/60">
                  <td className="px-4 py-3"><Link href={`/deals/${d.id}`} className="font-semibold hover:text-emerald-600">{d.name}</Link></td>
                  <td className="px-4 py-3 text-[var(--text-secondary)]">{d.company?.name || '—'}</td>
                  <td className="px-4 py-3"><span className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white" style={{ backgroundColor: d.stage?.color || '#059669' }}>{d.stage?.name}</span></td>
                  <td className="px-4 py-3 text-end font-bold text-emerald-600 tabular-nums">{formatCurrency(d.value)}</td>
                  <td className="px-4 py-3 text-center tabular-nums">{d.probability}%</td>
                  <td className="px-4 py-3"><StatusBadge status={d.priority} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="Create Deal">
        <form onSubmit={(e) => { e.preventDefault(); createDeal.mutate(); }} className="space-y-3">
          <div><label className="text-xs font-medium">Deal Name *</label><input required className="zx-input mt-1" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Enterprise SaaS Renewal" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="text-xs font-medium">Value ($) *</label><input type="number" required className="zx-input mt-1" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Priority')}</label><select className="zx-input mt-1" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}><option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option></select></div>
            <div><label className="text-xs font-medium">Stage</label><select className="zx-input mt-1" value={form.stageId} onChange={(e) => setForm({ ...form, stageId: e.target.value })}>{stages.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
            <div><label className="text-xs font-medium">Expected Close</label><input type="date" className="zx-input mt-1" value={form.expectedCloseDate} onChange={(e) => setForm({ ...form, expectedCloseDate: e.target.value })} /></div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowAdd(false)} className="zx-btn-outline">{t('Cancel')}</button>
            <button type="submit" className="zx-btn-primary">{t('Save')}</button>
          </div>
        </form>
      </Modal>
    </DashboardShell>
  );
}

export default function PipelinePage() {
  return (
    <RequirePerm perm="deals.view">
      <PipelinePageInner />
    </RequirePerm>
  );
}
