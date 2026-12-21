'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Download, Search, Building2, Trash2 } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, Modal, LoadingState, ErrorState } from '@/components/ui/primitives';
import { useCan } from '@/lib/permissions';
import { apiFetch, formatCurrency } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { RequirePerm } from '@/components/RequirePerm';

function CompaniesPageInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', industry: 'SaaS', website: '', size: '51-200', annualRevenue: '2000000', country: 'United States' });
  const can = useCan();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['companies', search],
    queryFn: () => apiFetch<any>(`/companies?search=${encodeURIComponent(search)}`),
  });

  const create = useMutation({
    mutationFn: () => apiFetch('/companies', { method: 'POST', body: JSON.stringify({ ...form, annualRevenue: Number(form.annualRevenue) || 0 }) }),
    onSuccess: () => { toast.success('Company created'); setOpen(false); qc.invalidateQueries({ queryKey: ['companies'] }); },
    onError: (e: any) => toast.error(e.message),
  });

  const del = useMutation({
    mutationFn: (id: string) => apiFetch(`/companies/${id}`, { method: 'DELETE' }),
    onSuccess: () => { toast.success('Company deleted'); qc.invalidateQueries({ queryKey: ['companies'] }); },
  });

  return (
    <DashboardShell>
      <PageHeader
        title={t('Companies')}
        subtitle="Manage enterprise accounts, industries, and linked pipeline value."
        actions={
          <>
            <button type="button" onClick={() => setOpen(true)} className="zx-btn-primary"><Plus className="h-4 w-4" /> Add Company</button>
          </>
        }
      />
      <div className="zx-card p-4 mb-4">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
          <input className="zx-input ps-9" placeholder={t('Search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {isLoading ? <LoadingState /> : error ? <ErrorState message={(error as Error).message} onRetry={() => refetch()} /> : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {(data?.data || []).map((co: any) => (
            <div key={co.id} className="zx-card p-5 flex flex-col justify-between gap-4 hover:border-emerald-500/40 transition">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="h-10 w-10 rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 flex items-center justify-center">
                    <Building2 className="h-5 w-5" />
                  </span>
                  <div>
                    <h3 className="font-semibold text-[var(--text-primary)]">{co.name}</h3>
                    <p className="text-xs text-[var(--text-muted)]">{co.industry || 'General'} · {co.country || '—'}</p>
                  </div>
                </div>
                <button type="button" onClick={() => del.mutate(co.id)} className="p-1.5 text-[var(--text-muted)] hover:text-rose-500"><Trash2 className="h-4 w-4" /></button>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[var(--divider-color)] text-xs">
                <div><div className="text-[var(--text-muted)]">Contacts</div><div className="font-bold">{co._count?.contacts ?? 0}</div></div>
                <div><div className="text-[var(--text-muted)]">Deals</div><div className="font-bold">{co._count?.deals ?? 0}</div></div>
                <div><div className="text-[var(--text-muted)]">Revenue</div><div className="font-bold text-emerald-600 tabular-nums">{formatCurrency(co.annualRevenue || 0)}</div></div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Add Company">
        <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="space-y-3">
          <div><label className="text-xs font-medium">Company Name *</label><input required className="zx-input mt-1" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="text-xs font-medium">{t('Industry')}</label><input className="zx-input mt-1" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Country')}</label><input className="zx-input mt-1" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Website')}</label><input className="zx-input mt-1" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="https://" /></div>
            <div><label className="text-xs font-medium">Annual Revenue ($)</label><input type="number" className="zx-input mt-1" value={form.annualRevenue} onChange={(e) => setForm({ ...form, annualRevenue: e.target.value })} /></div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className="zx-btn-outline">{t('Cancel')}</button>
            <button type="submit" className="zx-btn-primary">{t('Save')}</button>
          </div>
        </form>
      </Modal>
    </DashboardShell>
  );
}

export default function CompaniesPage() {
  return (
    <RequirePerm perm="companies.view">
      <CompaniesPageInner />
    </RequirePerm>
  );
}
