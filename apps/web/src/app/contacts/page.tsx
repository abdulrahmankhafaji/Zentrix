'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Download, Search, Trash2, Mail, Phone } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, StatusBadge, AvatarChip, Modal, LoadingState, ErrorState } from '@/components/ui/primitives';
import { useCan } from '@/lib/permissions';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { RequirePerm } from '@/components/RequirePerm';

function ContactsPageInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [contactType, setContactType] = useState('ALL');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', phone: '', jobTitle: '', contactType: 'CUSTOMER' });
  const can = useCan();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['contacts', search, contactType],
    queryFn: () => apiFetch<any>(`/contacts?search=${encodeURIComponent(search)}&contactType=${contactType}`),
  });

  const create = useMutation({
    mutationFn: () => apiFetch('/contacts', { method: 'POST', body: JSON.stringify(form) }),
    onSuccess: () => { toast.success('Contact created'); setOpen(false); setForm({ firstName: '', lastName: '', email: '', phone: '', jobTitle: '', contactType: 'CUSTOMER' }); qc.invalidateQueries({ queryKey: ['contacts'] }); },
    onError: (e: any) => toast.error(e.message),
  });

  const del = useMutation({
    mutationFn: (id: string) => apiFetch(`/contacts/${id}`, { method: 'DELETE' }),
    onSuccess: () => { toast.success('Contact removed'); qc.invalidateQueries({ queryKey: ['contacts'] }); },
  });

  return (
    <DashboardShell>
      <PageHeader
        title={t('Contacts')}
        subtitle="Manage customer relationships, partners, and key stakeholders."
        actions={
          <>
            <a href="/api/v1/contacts/export" className="zx-btn-outline"><Download className="h-4 w-4" /> {t('Export')}</a>
            <button type="button" onClick={() => setOpen(true)} className="zx-btn-primary"><Plus className="h-4 w-4" /> Add Contact</button>
          </>
        }
      />
      <div className="zx-card p-4 mb-4 flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
          <input className="zx-input ps-9" placeholder={t('Search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="zx-input w-44" value={contactType} onChange={(e) => setContactType(e.target.value)}>
          <option value="ALL">All Segments</option>
          <option value="CUSTOMER">Customer</option>
          <option value="LEAD">Prospect</option>
          <option value="OPPORTUNITY">Opportunity</option>
          <option value="PARTNER">Partner</option>
        </select>
      </div>

      {isLoading ? <LoadingState /> : error ? <ErrorState message={(error as Error).message} onRetry={() => refetch()} /> : (
        <div className="zx-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-main)] text-[11px] uppercase text-[var(--text-muted)] border-b border-[var(--border-color)]">
                <tr>
                  <th className="px-4 py-3 text-start">{t('Name')}</th>
                  <th className="px-4 py-3 text-start">Role</th>
                  <th className="px-4 py-3 text-start">{t('Company')}</th>
                  <th className="px-4 py-3 text-start">Contact Info</th>
                  <th className="px-4 py-3 text-start">Segment</th>
                  <th className="px-4 py-3 text-end">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--divider-color)]">
                {(data?.data || []).map((c: any) => (
                  <tr key={c.id} className="hover:bg-[var(--bg-secondary)]/60">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5 font-medium">
                        <AvatarChip name={`${c.firstName} ${c.lastName}`} size="sm" />
                        {c.firstName} {c.lastName}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[var(--text-secondary)]">{c.jobTitle || '—'}</td>
                    <td className="px-4 py-3 text-[var(--text-secondary)]">{c.company?.name || '—'}</td>
                    <td className="px-4 py-3 text-xs text-[var(--text-secondary)] space-y-0.5">
                      <div className="flex items-center gap-1.5"><Mail className="h-3 w-3" /> {c.email}</div>
                      {c.phone && <div className="flex items-center gap-1.5"><Phone className="h-3 w-3" /> {c.phone}</div>}
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={c.contactType || 'CUSTOMER'} /></td>
                    <td className="px-4 py-3 text-end">
                      <button type="button" onClick={() => del.mutate(c.id)} className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-500"><Trash2 className="h-4 w-4" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Add Contact">
        <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><label className="text-xs font-medium">{t('First Name')} *</label><input required className="zx-input mt-1" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Last Name')} *</label><input required className="zx-input mt-1" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Email')} *</label><input required type="email" className="zx-input mt-1" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Phone')}</label><input className="zx-input mt-1" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Job Title')}</label><input className="zx-input mt-1" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} /></div>
            <div><label className="text-xs font-medium">Segment</label><select className="zx-input mt-1" value={form.contactType} onChange={(e) => setForm({ ...form, contactType: e.target.value })}><option value="CUSTOMER">Customer</option><option value="LEAD">Prospect</option><option value="OPPORTUNITY">Opportunity</option><option value="PARTNER">Partner</option></select></div>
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

export default function ContactsPage() {
  return (
    <RequirePerm perm="contacts.view">
      <ContactsPageInner />
    </RequirePerm>
  );
}
