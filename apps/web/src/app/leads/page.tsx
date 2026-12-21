'use client';

import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Download, Search, Trash2, Eye } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, StatusBadge, AvatarChip, Modal, LoadingState, ErrorState, EmptyState } from '@/components/ui/primitives';
import { useCan } from '@/lib/permissions';
import { apiFetch, formatCurrency } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { RequirePerm } from '@/components/RequirePerm';

function LeadsInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const sp = useSearchParams();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [showCreate, setShowCreate] = useState(sp.get('new') === '1');
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', phone: '', companyName: '', source: 'Website', estimatedValue: '15000', priority: 'MEDIUM', status: 'NEW' });
  const can = useCan();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['leads', search, status, page],
    queryFn: () => apiFetch<any>(`/leads?page=${page}&limit=12&search=${encodeURIComponent(search)}&status=${status}`),
  });

  const createLead = useMutation({
    mutationFn: () => apiFetch('/leads', { method: 'POST', body: JSON.stringify({ ...form, estimatedValue: Number(form.estimatedValue) || 0 }) }),
    onSuccess: () => {
      toast.success('Lead created');
      setShowCreate(false);
      setForm({ firstName: '', lastName: '', email: '', phone: '', companyName: '', source: 'Website', estimatedValue: '15000', priority: 'MEDIUM', status: 'NEW' });
      qc.invalidateQueries({ queryKey: ['leads'] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const bulkDelete = useMutation({
    mutationFn: () => apiFetch('/leads/bulk-delete', { method: 'POST', body: JSON.stringify({ ids: selected }) }),
    onSuccess: () => { toast.success('Selected leads deleted'); setSelected([]); qc.invalidateQueries({ queryKey: ['leads'] }); },
    onError: (e: any) => toast.error(e.message),
  });

  const deleteOne = useMutation({
    mutationFn: (id: string) => apiFetch(`/leads/${id}`, { method: 'DELETE' }),
    onSuccess: () => { toast.success('Lead deleted'); qc.invalidateQueries({ queryKey: ['leads'] }); },
    onError: (e: any) => toast.error(e.message),
  });

  const toggleAll = () => {
    const items = data?.data || [];
    setSelected(selected.length === items.length ? [] : items.map((l: any) => l.id));
  };

  return (
    <DashboardShell>
      <PageHeader
        title={t('Leads')}
        subtitle="Track, qualify, and convert prospects across every acquisition channel."
        actions={
          <>
            {can('leads.export') && <a href="/api/v1/leads/export" className="zx-btn-outline">
              <Download className="h-4 w-4" /> <span>{t('Export')}</span>
            </a>}
            {can('leads.create') && <button type="button" onClick={() => setShowCreate(true)} className="zx-btn-primary">
              <Plus className="h-4 w-4" /> <span>{t('Add Lead')}</span>
            </button>}
          </>
        }
      />

      {/* Toolbar */}
      <div className="zx-card p-4 mb-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
          <input className="zx-input ps-9" placeholder={t('Search')} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </div>
        <select className="zx-input w-40" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="ALL">{t('Status')}: All</option>
          <option value="NEW">New</option>
          <option value="CONTACTED">Contacted</option>
          <option value="QUALIFIED">Qualified</option>
          <option value="PROPOSAL">Proposal</option>
          <option value="CONVERTED">Converted</option>
          <option value="LOST">Lost</option>
        </select>
        {selected.length > 0 && (
          <button type="button" onClick={() => bulkDelete.mutate()} className="zx-btn-danger text-xs">
            <Trash2 className="h-3.5 w-3.5" /> Delete ({selected.length})
          </button>
        )}
      </div>

      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={(error as Error).message} onRetry={() => refetch()} />
      ) : (data?.data || []).length === 0 ? (
        <EmptyState title="No leads found" description="Create your first lead or adjust search filters." action={<button onClick={() => setShowCreate(true)} className="zx-btn-primary">{t('Add Lead')}</button>} />
      ) : (
        <div className="zx-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-main)] text-[11px] uppercase text-[var(--text-muted)] border-b border-[var(--border-color)]">
                <tr>
                  <th className="px-4 py-3 text-start w-10"><input type="checkbox" checked={selected.length === data.data.length && data.data.length > 0} onChange={toggleAll} /></th>
                  <th className="px-4 py-3 text-start font-semibold">{t('Name')}</th>
                  <th className="px-4 py-3 text-start font-semibold">{t('Company')}</th>
                  <th className="px-4 py-3 text-start font-semibold">{t('Status')}</th>
                  <th className="px-4 py-3 text-start font-semibold">{t('Source')}</th>
                  <th className="px-4 py-3 text-start font-semibold">{t('Score')}</th>
                  <th className="px-4 py-3 text-end font-semibold">{t('Value')}</th>
                  <th className="px-4 py-3 text-start font-semibold">{t('Owner')}</th>
                  <th className="px-4 py-3 text-end font-semibold">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--divider-color)]">
                {data.data.map((lead: any) => (
                  <tr key={lead.id} className="hover:bg-[var(--bg-secondary)]/60 transition">
                    <td className="px-4 py-3">
                      <input type="checkbox" checked={selected.includes(lead.id)} onChange={() => setSelected((prev) => prev.includes(lead.id) ? prev.filter((x) => x !== lead.id) : [...prev, lead.id])} />
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/leads/${lead.id}`} className="flex items-center gap-2.5 font-medium text-[var(--text-primary)] hover:text-emerald-600">
                        <AvatarChip name={`${lead.firstName} ${lead.lastName}`} size="sm" />
                        <div>
                          <div>{lead.firstName} {lead.lastName}</div>
                          <div className="text-[11px] text-[var(--text-muted)] font-normal">{lead.email}</div>
                        </div>
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-[var(--text-secondary)]">{lead.companyName || '—'}</td>
                    <td className="px-4 py-3"><StatusBadge status={lead.status} /></td>
                    <td className="px-4 py-3 text-[var(--text-secondary)]">{lead.source}</td>
                    <td className="px-4 py-3 font-semibold tabular-nums">{lead.score}/100</td>
                    <td className="px-4 py-3 text-end font-semibold tabular-nums">{formatCurrency(lead.estimatedValue)}</td>
                    <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">{lead.owner ? `${lead.owner.firstName} ${lead.owner.lastName}` : 'Unassigned'}</td>
                    <td className="px-4 py-3 text-end">
                      <div className="inline-flex items-center gap-1">
                        <Link href={`/leads/${lead.id}`} className="p-1.5 rounded-lg hover:bg-[var(--bg-secondary)] text-[var(--text-secondary)]" title="View"><Eye className="h-4 w-4" /></Link>
                        <button type="button" onClick={() => deleteOne.mutate(lead.id)} className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-500" title="Delete"><Trash2 className="h-4 w-4" /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 border-t border-[var(--divider-color)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>Total: {data.meta.total} leads</span>
            <div className="flex items-center gap-2">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="zx-btn-outline py-1 px-2.5 text-xs">{t('Previous')}</button>
              <span>{page} / {data.meta.totalPages}</span>
              <button disabled={page >= data.meta.totalPages} onClick={() => setPage(page + 1)} className="zx-btn-outline py-1 px-2.5 text-xs">{t('Next')}</button>
            </div>
          </div>
        </div>
      )}

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title={t('Add Lead')}>
        <form onSubmit={(e) => { e.preventDefault(); createLead.mutate(); }} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="text-xs font-medium">{t('First Name')} *</label><input required className="zx-input mt-1" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Last Name')} *</label><input required className="zx-input mt-1" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Email')} *</label><input required type="email" className="zx-input mt-1" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Phone')}</label><input className="zx-input mt-1" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Company')}</label><input className="zx-input mt-1" value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Source')}</label><select className="zx-input mt-1" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })}><option>Website</option><option>LinkedIn</option><option>Referral</option><option>Cold Outreach</option><option>Paid Ads</option></select></div>
            <div><label className="text-xs font-medium">{t('Value')} ($)</label><input type="number" className="zx-input mt-1" value={form.estimatedValue} onChange={(e) => setForm({ ...form, estimatedValue: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Priority')}</label><select className="zx-input mt-1" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}><option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option></select></div>
          </div>
          <div className="flex justify-end gap-2 pt-3">
            <button type="button" onClick={() => setShowCreate(false)} className="zx-btn-outline">{t('Cancel')}</button>
            <button type="submit" disabled={createLead.isPending} className="zx-btn-primary">{t('Save')}</button>
          </div>
        </form>
      </Modal>
    </DashboardShell>
  );
}

function LeadsPageInner() {
  return <Suspense><LeadsInner /></Suspense>;
}

export default function LeadsPage() {
  return (
    <RequirePerm perm="leads.view">
      <LeadsPageInner />
    </RequirePerm>
  );
}
