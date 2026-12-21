'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer, Receipt } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, StatusBadge, LoadingState } from '@/components/ui/primitives';
import { apiFetch, formatCurrency } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { RequirePerm } from '@/components/RequirePerm';

function InvoicesPageInner() {
  const { t } = useI18n();
  const { data, isLoading } = useQuery({ queryKey: ['invoices'], queryFn: () => apiFetch<any>('/billing/invoices') });
  const invoices: any[] = data?.data || [];

  return (
    <DashboardShell>
      <PageHeader title={t('Invoices')} subtitle="Billing history and downloadable receipts for your organization." actions={<button type="button" onClick={() => window.print()} className="zx-btn-outline"><Printer className="h-4 w-4" /> Print</button>} />
      {isLoading ? <LoadingState /> : (
        <div className="zx-card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-[var(--bg-main)] text-[11px] uppercase text-[var(--text-muted)] border-b border-[var(--border-color)]">
              <tr>
                <th className="px-5 py-3 text-start">Invoice #</th>
                <th className="px-5 py-3 text-start">Description</th>
                <th className="px-5 py-3 text-start">Date</th>
                <th className="px-5 py-3 text-start">{t('Status')}</th>
                <th className="px-5 py-3 text-end">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--divider-color)]">
              {invoices.map((inv: any) => (
                <tr key={inv.id}>
                  <td className="px-5 py-3 font-mono text-xs flex items-center gap-2"><Receipt className="h-4 w-4 text-emerald-600" /> {inv.invoiceNumber}</td>
                  <td className="px-5 py-3 text-[var(--text-secondary)]">{inv.description}</td>
                  <td className="px-5 py-3 text-xs text-[var(--text-muted)]">{inv.issuedAt ? new Date(inv.issuedAt).toLocaleDateString() : '—'}</td>
                  <td className="px-5 py-3"><StatusBadge status={inv.status} /></td>
                  <td className="px-5 py-3 text-end font-bold tabular-nums">{formatCurrency(inv.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DashboardShell>
  );
}

export default function InvoicesPage() {
  return (
    <RequirePerm perm="billing.view">
      <InvoicesPageInner />
    </RequirePerm>
  );
}
