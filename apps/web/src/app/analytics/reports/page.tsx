'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid,
  BarChart, Bar,
} from 'recharts';
import { Download, TrendingUp, DollarSign, Briefcase, Award } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, KpiCard, LoadingState, ErrorState } from '@/components/ui/primitives';
import { apiFetch, formatCurrency } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { RequirePerm } from '@/components/RequirePerm';

function ReportsPageInner() {
  const { t } = useI18n();
  const [range, setRange] = useState('30d');
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['reports', range],
    queryFn: () => apiFetch<any>(`/analytics/sales-reports?range=${range}`),
  });
  const m = data?.metrics || {};
  const stages: any[] = data?.dealsByStage || [];

  return (
    <DashboardShell>
      <PageHeader
        title={t('Sales Reports')}
        subtitle="Executive pipeline velocity, revenue attribution, and deal breakdowns."
        actions={
          <>
            <select className="zx-input w-36 py-2" value={range} onChange={(e) => setRange(e.target.value)}>
              <option value="7d">{t('Last 7 Days')}</option>
              <option value="30d">{t('Last 30 Days')}</option>
              <option value="90d">{t('Last 90 Days')}</option>
              <option value="1y">{t('This Year')}</option>
            </select>
            <a href="/api/v1/deals/export" className="zx-btn-primary">
              <Download className="h-4 w-4" /> {t('Export')} CSV
            </a>
          </>
        }
      />

      {isLoading ? <LoadingState /> : error ? <ErrorState message={(error as Error).message} onRetry={() => refetch()} /> : (
        <div className="space-y-6">
          <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <KpiCard label={t('Total Revenue')} value={formatCurrency(m.totalRevenue)} trend="+18.2%" icon={DollarSign} />
            <KpiCard label="Total Deals" value={String(m.totalDeals ?? 0)} icon={Briefcase} tone="blue" />
            <KpiCard label="Won Deals" value={String(m.wonDeals ?? 0)} icon={Award} tone="emerald" />
            <KpiCard label="Avg Deal Value" value={formatCurrency(m.averageDealValue)} icon={TrendingUp} tone="amber" />
          </div>

          <div className="grid lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 zx-card p-5">
              <h2 className="text-base font-semibold mb-4">Revenue Over Time</h2>
              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data?.revenueOverTime || []}>
                    <defs>
                      <linearGradient id="repGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#059669" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                    <XAxis dataKey="week" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <Tooltip formatter={(v: any) => formatCurrency(Number(v))} />
                    <Area type="monotone" dataKey="revenue" stroke="#059669" strokeWidth={2.5} fill="url(#repGrad)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="lg:col-span-5 zx-card p-5">
              <h2 className="text-base font-semibold mb-4">Revenue by Source</h2>
              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.revenueBySource || []} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" horizontal={false} />
                    <XAxis type="number" tick={{ fontSize: 11, fill: '#94A3B8' }} />
                    <YAxis type="category" dataKey="source" width={100} tick={{ fontSize: 11, fill: '#64748B' }} />
                    <Tooltip formatter={(v: any) => formatCurrency(Number(v))} />
                    <Bar dataKey="value" fill="#059669" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="zx-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--divider-color)]"><h2 className="text-base font-semibold">Deal Stage Breakdown</h2></div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[var(--bg-main)] text-[11px] uppercase text-[var(--text-muted)]">
                  <tr>
                    <th className="px-5 py-3 text-start">Stage</th>
                    <th className="px-5 py-3 text-center">Deals</th>
                    <th className="px-5 py-3 text-end">Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--divider-color)]">
                  {stages.map((st: any) => (
                    <tr key={st.name || st.stage}>
                      <td className="px-5 py-3 font-medium flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: st.color || '#059669' }} />{st.name || st.stage}</td>
                      <td className="px-5 py-3 text-center tabular-nums">{st.count}</td>
                      <td className="px-5 py-3 text-end font-semibold text-emerald-600 tabular-nums">{formatCurrency(st.value || 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </DashboardShell>
  );
}

export default function ReportsPage() {
  return (
    <RequirePerm perm="analytics.view">
      <ReportsPageInner />
    </RequirePerm>
  );
}
