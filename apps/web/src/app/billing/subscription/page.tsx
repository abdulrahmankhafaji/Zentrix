'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CreditCard, ArrowUpRight } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, StatusBadge, LoadingState } from '@/components/ui/primitives';
import { apiFetch, formatCurrency } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { RequirePerm } from '@/components/RequirePerm';

function SubscriptionPageInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['subscription'], queryFn: () => apiFetch<any>('/billing/subscription') });

  const cancel = useMutation({
    mutationFn: () => apiFetch('/billing/cancel', { method: 'POST' }),
    onSuccess: () => { toast.success('Scheduled to cancel at period end'); qc.invalidateQueries({ queryKey: ['subscription'] }); },
  });

  const sub = data?.subscription;
  const usage = data?.usage || {};
  const plan = sub?.plan;

  const meters = [
    { label: 'Team Seats', used: usage.members || 0, max: plan?.maxMembers || 15 },
    { label: 'Workspaces', used: usage.workspaces || 0, max: plan?.maxWorkspaces || 5 },
    { label: 'Leads Stored', used: usage.leads || 0, max: plan?.maxLeads || 10000 },
    { label: 'AI Requests (Month)', used: usage.aiRequests || 0, max: plan?.maxAiRequests || 1000 },
  ];

  return (
    <DashboardShell>
      <PageHeader
        title={t('Subscription')}
        subtitle={`Active mode: ${data?.providerMode || 'SANDBOX'} — Manage entitlements and resource quotas.`}
        actions={<Link href="/billing/plans" className="zx-btn-primary">Change Plan <ArrowUpRight className="h-4 w-4" /></Link>}
      />
      {isLoading ? <LoadingState /> : (
        <div className="space-y-6">
          <div className="zx-card p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <span className="h-12 w-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center"><CreditCard className="h-6 w-6" /></span>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold">{plan?.name || 'Starter'} Plan</h2>
                  <StatusBadge status={sub?.status || 'ACTIVE'} />
                </div>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Billing: {sub?.billingCycle || 'MONTHLY'} · {formatCurrency(sub?.billingCycle === 'ANNUAL' ? plan?.annualPrice || 0 : plan?.monthlyPrice || 0)}/mo
                </p>
              </div>
            </div>
            {!sub?.cancelAtPeriodEnd && (
              <button type="button" onClick={() => cancel.mutate()} className="zx-btn-outline text-xs text-rose-600 border-rose-200 hover:bg-rose-50">
                Cancel at Period End
              </button>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            {meters.map((m) => {
              const pct = Math.min(100, Math.round((m.used / Math.max(m.max, 1)) * 100));
              return (
                <div key={m.label} className="zx-card p-5 space-y-2.5">
                  <div className="flex justify-between text-sm">
                    <span className="font-medium">{m.label}</span>
                    <span className="font-bold tabular-nums">{m.used} / {m.max >= 999999 ? '∞' : m.max.toLocaleString()}</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[var(--bg-secondary)] overflow-hidden">
                    <div className="h-full rounded-full bg-gradient-to-r from-[#064E3B] to-[#10B981]" style={{ width: `${Math.max(4, pct)}%` }} />
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">{pct}% utilized</div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </DashboardShell>
  );
}

export default function SubscriptionPage() {
  return (
    <RequirePerm perm="billing.view">
      <SubscriptionPageInner />
    </RequirePerm>
  );
}
