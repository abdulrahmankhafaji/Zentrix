'use client';

import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, LoadingState } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { RequirePerm } from '@/components/RequirePerm';

function OrganizationSettingsPageInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data: org, isLoading } = useQuery({ queryKey: ['org-current'], queryFn: () => apiFetch<any>('/organizations/current') });
  const [form, setForm] = useState({ name: '', industry: '', website: '', companySize: '', country: '', timezone: '', defaultCurrency: 'USD' });

  useEffect(() => {
    if (org) setForm({ name: org.name || '', industry: org.industry || '', website: org.website || '', companySize: org.companySize || '', country: org.country || '', timezone: org.timezone || 'UTC', defaultCurrency: org.defaultCurrency || 'USD' });
  }, [org]);

  const save = useMutation({
    mutationFn: () => apiFetch('/organizations/current', { method: 'PATCH', body: JSON.stringify(form) }),
    onSuccess: () => { toast.success('Organization saved'); qc.invalidateQueries({ queryKey: ['org-current'] }); },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <DashboardShell>
      <PageHeader title={t('Organization Settings')} subtitle="Manage company profile, locale defaults, and timezone." />
      {isLoading ? <LoadingState /> : (
        <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="zx-card p-6 max-w-2xl space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div><label className="text-xs font-medium">Organization Name</label><input required className="zx-input mt-1" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Industry')}</label><input className="zx-input mt-1" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Website')}</label><input className="zx-input mt-1" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Company Size')}</label><input className="zx-input mt-1" value={form.companySize} onChange={(e) => setForm({ ...form, companySize: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Country')}</label><input className="zx-input mt-1" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} /></div>
            <div><label className="text-xs font-medium">{t('Time Zone')}</label><input className="zx-input mt-1" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} /></div>
            <div><label className="text-xs font-medium">Default Currency</label><select className="zx-input mt-1" value={form.defaultCurrency} onChange={(e) => setForm({ ...form, defaultCurrency: e.target.value })}><option>USD</option><option>EUR</option><option>GBP</option><option>EGP</option><option>SAR</option><option>AED</option></select></div>
          </div>
          <div className="pt-2"><button type="submit" disabled={save.isPending} className="zx-btn-primary">{t('Save')}</button></div>
        </form>
      )}
    </DashboardShell>
  );
}

export default function OrganizationSettingsPage() {
  return (
    <RequirePerm perm="organization.settings.view">
      <OrganizationSettingsPageInner />
    </RequirePerm>
  );
}
