'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Mail, Phone, Building2, ArrowRightCircle, Trash2, Send } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { AvatarChip, StatusBadge, LoadingState, ErrorState, Modal } from '@/components/ui/primitives';
import { apiFetch, formatCurrency } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { useCan } from '@/lib/permissions';

export default function LeadDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { t } = useI18n();
  const [tab, setTab] = useState<'activity' | 'notes' | 'tasks'>('activity');
  const [note, setNote] = useState('');
  const [showConvert, setShowConvert] = useState(false);
  const [convertForm, setConvertForm] = useState({ dealTitle: '', value: '' });
  const can = useCan();

  const { data: lead, isLoading, error, refetch } = useQuery({
    queryKey: ['lead', id],
    queryFn: () => apiFetch<any>(`/leads/${id}`),
  });

  const addNote = useMutation({
    mutationFn: () => {
      const updated = [lead?.notes, `[${new Date().toLocaleDateString()}] ${note}`].filter(Boolean).join('\n');
      return apiFetch(`/leads/${id}`, { method: 'PATCH', body: JSON.stringify({ notes: updated }) });
    },
    onSuccess: () => { toast.success('Note saved'); setNote(''); qc.invalidateQueries({ queryKey: ['lead', id] }); },
  });

  const convert = useMutation({
    mutationFn: () => apiFetch(`/leads/${id}/convert`, {
      method: 'POST',
      body: JSON.stringify({ createDeal: true, dealName: convertForm.dealTitle || `${lead.companyName || lead.lastName} Deal`, dealValue: Number(convertForm.value) || Number(lead.estimatedValue) || 0 }),
    }),
    onSuccess: (res: any) => {
      toast.success('Lead converted to Contact & Deal!');
      setShowConvert(false);
      qc.invalidateQueries({ queryKey: ['lead', id] });
      if (res.deal?.id) router.push(`/deals/${res.deal.id}`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const del = useMutation({
    mutationFn: () => apiFetch(`/leads/${id}`, { method: 'DELETE' }),
    onSuccess: () => { toast.success('Lead deleted'); router.push('/leads'); },
  });

  return (
    <DashboardShell>
      {isLoading ? <LoadingState /> : error ? <ErrorState message={(error as Error).message} onRetry={() => refetch()} /> : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Link href="/leads" className="zx-btn-outline p-2"><ArrowLeft className="h-4 w-4 rtl:rotate-180" /></Link>
              <AvatarChip name={`${lead.firstName} ${lead.lastName}`} size="lg" />
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-bold">{lead.firstName} {lead.lastName}</h1>
                  <StatusBadge status={lead.status} />
                </div>
                <p className="text-xs text-[var(--text-secondary)]">{lead.companyName || 'Independent'} · Score {lead.score}/100</p>
              </div>
            </div>
            <div className="flex gap-2">
              {lead.status !== 'CONVERTED' && (
                <button type="button" onClick={() => { setConvertForm({ dealTitle: `${lead.companyName || lead.firstName} Opportunity`, value: String(lead.estimatedValue || 0) }); setShowConvert(true); }} className="zx-btn-primary">
                  <ArrowRightCircle className="h-4 w-4" /> Convert Lead
                </button>
              )}
              {can('leads.delete') && <button type="button" onClick={() => del.mutate()} className="zx-btn-danger"><Trash2 className="h-4 w-4" /></button>}
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-5">
            <div className="lg:col-span-4 space-y-4">
              <div className="zx-card p-5 space-y-3 text-sm">
                <h2 className="font-semibold text-[var(--text-primary)]">Lead Information</h2>
                <div className="flex items-center gap-2 text-[var(--text-secondary)]"><Mail className="h-4 w-4 text-emerald-600" /> {lead.email}</div>
                <div className="flex items-center gap-2 text-[var(--text-secondary)]"><Phone className="h-4 w-4 text-emerald-600" /> {lead.phone || '—'}</div>
                <div className="flex items-center gap-2 text-[var(--text-secondary)]"><Building2 className="h-4 w-4 text-emerald-600" /> {lead.companyName || '—'}</div>
                <div className="pt-3 border-t border-[var(--divider-color)] space-y-2 text-xs">
                  <div className="flex justify-between"><span className="text-[var(--text-muted)]">Estimated Value</span><span className="font-bold text-emerald-600">{formatCurrency(lead.estimatedValue)}</span></div>
                  <div className="flex justify-between"><span className="text-[var(--text-muted)]">Source</span><span className="font-medium">{lead.source}</span></div>
                  <div className="flex justify-between"><span className="text-[var(--text-muted)]">Priority</span><StatusBadge status={lead.priority} /></div>
                  <div className="flex justify-between"><span className="text-[var(--text-muted)]">Owner</span><span>{lead.owner ? `${lead.owner.firstName} ${lead.owner.lastName}` : 'Unassigned'}</span></div>
                </div>
              </div>
              <div className="zx-card p-5 text-sm">
                <h2 className="font-semibold mb-2">Notes</h2>
                <p className="text-xs text-[var(--text-secondary)]">{lead.notes || 'No summary notes yet.'}</p>
              </div>
            </div>

            <div className="lg:col-span-8 zx-card p-5">
              <div className="flex gap-2 border-b border-[var(--divider-color)] pb-3 mb-4">
                {(['activity', 'notes', 'tasks'] as const).map((tb) => (
                  <button key={tb} type="button" onClick={() => setTab(tb)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${tab === tb ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]'}`}>
                    {tb}
                  </button>
                ))}
              </div>

              {(tab === 'activity' || tab === 'notes') && (
                <div className="space-y-4">
                  <div className="flex gap-2">
                    <input className="zx-input flex-1" placeholder="Write a follow-up note..." value={note} onChange={(e) => setNote(e.target.value)} />
                    <button type="button" disabled={!note.trim()} onClick={() => addNote.mutate()} className="zx-btn-primary"><Send className="h-4 w-4" /></button>
                  </div>
                  <div className="space-y-3">
                    {(lead.activities || []).filter((a: any) => tab === 'activity' || a.type === 'note').map((a: any) => (
                      <div key={a.id} className="rounded-xl border border-[var(--border-color)] p-3.5 text-sm">
                        <div className="flex items-center justify-between"><span className="font-medium">{a.summary || a.title || a.action}</span><StatusBadge status={a.action || a.type} /></div>
                        <p className="text-xs text-[var(--text-secondary)] mt-1">{a.actorName || a.description || ''}</p>
                        <div className="text-[10px] text-[var(--text-muted)] mt-1">{new Date(a.createdAt).toLocaleString()}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {tab === 'tasks' && (
                <div className="space-y-2">
                  {(lead.tasks || []).length === 0 ? <p className="text-xs text-[var(--text-muted)] py-6 text-center">No tasks linked to this lead yet.</p> : lead.tasks.map((tk: any) => (
                    <div key={tk.id} className="flex items-center justify-between rounded-xl border border-[var(--border-color)] p-3">
                      <div>
                        <div className="text-sm font-medium">{tk.title}</div>
                        <div className="text-xs text-[var(--text-muted)]">Due {tk.dueAt ? new Date(tk.dueAt).toLocaleDateString() : '—'}</div>
                      </div>
                      <StatusBadge status={tk.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <Modal open={showConvert} onClose={() => setShowConvert(false)} title="Convert Lead to Contact & Deal">
        <div className="space-y-3">
          <div><label className="text-xs font-medium">Deal Title</label><input className="zx-input mt-1" value={convertForm.dealTitle} onChange={(e) => setConvertForm({ ...convertForm, dealTitle: e.target.value })} /></div>
          <div><label className="text-xs font-medium">Deal Value ($)</label><input type="number" className="zx-input mt-1" value={convertForm.value} onChange={(e) => setConvertForm({ ...convertForm, value: e.target.value })} /></div>
          <p className="text-xs text-[var(--text-secondary)]">This atomically creates a Contact, links/creates the Company, opens a Deal in the first pipeline stage, and marks the lead Converted.</p>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowConvert(false)} className="zx-btn-outline">{t('Cancel')}</button>
            <button type="button" disabled={convert.isPending} onClick={() => convert.mutate()} className="zx-btn-primary">Confirm Conversion</button>
          </div>
        </div>
      </Modal>
    </DashboardShell>
  );
}
