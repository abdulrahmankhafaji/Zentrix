'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, LoadingState } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { useCan } from '@/lib/permissions';
import { RequirePerm } from '@/components/RequirePerm';

function BillingPlansPageInner() {
  const can = useCan();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [interval, setInterval] = useState<'monthly' | 'annual'>('monthly');

  const { data: plans = [], isLoading } = useQuery({ queryKey: ['public-plans'], queryFn: () => apiFetch<any[]>('/billing/plans') });
  const { data: sub } = useQuery({ queryKey: ['subscription'], queryFn: () => apiFetch<any>('/billing/subscription') });

  const subscribe = useMutation({
    mutationFn: (planSlug: string) => apiFetch<any>('/billing/change-plan', { method: 'POST', body: JSON.stringify({ planSlug, billingCycle: interval.toUpperCase() }) }),
    onSuccess: (res: any) => {
      // With a payment provider configured the API returns a Checkout URL and the
      // plan only changes after the provider confirms it by webhook.
      if (res?.requiresPayment && res?.checkoutUrl) {
        window.location.href = res.checkoutUrl;
        return;
      }
      toast.success(res?.notice || 'Subscription updated');
      qc.invalidateQueries({ queryKey: ['subscription'] });
      qc.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const billingEnabled = Boolean(sub?.billingEnabled);
  const sandbox = Boolean(sub?.sandboxPlanChanges);
  const upgradeBlocked = !billingEnabled && !sandbox;

  return (
    <DashboardShell>
      <PageHeader
        title={t('Plans')}
        subtitle={billingEnabled
          ? 'Upgrade or adjust your ZENTRIX CRM subscription. Payments are handled by the configured provider.'
          : sandbox
          ? 'Sandbox mode: plan changes apply locally and no card is charged. Configure a payment provider before going live.'
          : 'Paid plan changes are disabled because no payment provider is configured on this deployment.'}
        actions={
          <div className="inline-flex rounded-full border border-[var(--border-color)] bg-[var(--bg-card)] p-1">
            <button onClick={() => setInterval('monthly')} className={`px-3.5 py-1 rounded-full text-xs font-semibold ${interval === 'monthly' ? 'bg-[#059669] text-white' : 'text-[var(--text-secondary)]'}`}>{t('Monthly')}</button>
            <button onClick={() => setInterval('annual')} className={`px-3.5 py-1 rounded-full text-xs font-semibold ${interval === 'annual' ? 'bg-[#059669] text-white' : 'text-[var(--text-secondary)]'}`}>{t('Annually')} (-20%)</button>
          </div>
        }
      />
      {isLoading ? <LoadingState /> : (
        <div className="grid md:grid-cols-3 gap-5">
          {plans.map((p: any) => {
            const isCurrent = sub?.subscription?.plan?.slug === p.slug;
            return (
              <div key={p.id} className={`zx-card p-6 flex flex-col ${p.isPopular ? 'border-2 border-[#059669]' : ''}`}>
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-bold">{p.name}</h3>
                  {isCurrent && <span className="rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-[10px] font-bold">CURRENT</span>}
                </div>
                <p className="text-xs text-[var(--text-secondary)] mt-1">{p.description}</p>
                <div className="my-5 text-3xl font-extrabold tabular-nums">
                  {p.isCustom ? 'Custom' : `$${interval === 'annual' ? p.annualPrice : p.monthlyPrice}`}
                  {!p.isCustom && <span className="text-xs font-normal text-[var(--text-muted)]"> / mo</span>}
                </div>
                <ul className="space-y-2 text-xs text-[var(--text-secondary)] flex-1 mb-6">
                  {(p.features || []).map((f: string) => <li key={f} className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-emerald-600" />{f}</li>)}
                </ul>
                <button
                  type="button"
                  disabled={isCurrent || p.isCustom || subscribe.isPending || (upgradeBlocked && !p.isCustom) || !can('billing.manage')}
                  onClick={() => subscribe.mutate(p.slug)}
                  className={isCurrent || !can('billing.manage') ? 'zx-btn-outline opacity-60' : 'zx-btn-primary'}
                >
                  {isCurrent ? 'Active Plan' : p.isCustom ? 'Contact Sales' : `Switch to ${p.name}`}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </DashboardShell>
  );
}

export default function BillingPlansPage() {
  return (
    <RequirePerm perm="billing.view">
      <BillingPlansPageInner />
    </RequirePerm>
  );
}
