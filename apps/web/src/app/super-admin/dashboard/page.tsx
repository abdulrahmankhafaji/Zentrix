'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, AreaChart, Area, XAxis, YAxis, CartesianGrid } from 'recharts';
import { Building2, Users, DollarSign, CreditCard, Activity } from 'lucide-react';
import { SuperAdminShell } from '@/components/layout/super-admin-shell';
import { KpiCard, StatusBadge, LoadingState, ErrorState } from '@/components/ui/primitives';
import { apiFetch, formatCurrency } from '@/lib/api';

const COLORS = ['#059669', '#0EA5E9', '#6366F1', '#F59E0B'];

export default function SuperAdminDashboardPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['sa-dashboard'],
    queryFn: () => apiFetch<any>('/super-admin/dashboard'),
  });
  const m = data?.metrics || {};

  return (
    <SuperAdminShell>
      {isLoading ? <LoadingState /> : error ? <ErrorState message={(error as Error).message} onRetry={() => refetch()} /> : (
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text-primary)]">Platform Command Center</h1>
            <p className="text-sm text-[var(--text-secondary)]">Cross-tenant SaaS telemetry, revenue health, and platform governance.</p>
          </div>

          <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <KpiCard label="Total Organizations" value={String(m.totalOrganizations ?? 0)} icon={Building2} tone="emerald" />
            <KpiCard label="Total Users" value={String(m.totalUsers ?? 0)} icon={Users} tone="blue" />
            <KpiCard label="Platform MRR" value={formatCurrency(m.mrr ?? 0)} trend={`Churn ${m.churnRate ?? 0}%`} icon={DollarSign} tone="emerald" />
            <KpiCard label="Active Subscriptions" value={String(m.activeSubscriptions ?? 0)} icon={CreditCard} tone="purple" />
          </div>

          <div className="grid lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 zx-card p-5">
              <h2 className="text-base font-semibold mb-4">MRR Growth Trend</h2>
              <div className="h-56 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data?.revenueGrowth || []}>
                    <defs>
                      <linearGradient id="saGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#059669" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <Tooltip formatter={(v: any) => formatCurrency(Number(v))} />
                    <Area type="monotone" dataKey="mrr" stroke="#059669" strokeWidth={2.5} fill="url(#saGrad)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 zx-card p-5">
              <h2 className="text-base font-semibold mb-2">Plan Distribution</h2>
              <div className="h-44 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={data?.planDistribution || []} dataKey="value" nameKey="name" innerRadius={44} outerRadius={68} paddingAngle={3}>
                      {(data?.planDistribution || []).map((_: any, i: number) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1.5 text-xs mt-2">
                {(data?.planDistribution || []).map((p: any, i: number) => (
                  <div key={p.name} className="flex justify-between">
                    <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: COLORS[i % COLORS.length] }} />{p.name}</span>
                    <span className="font-bold">{p.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 zx-card p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold">Recent Organizations</h2>
                <Link href="/super-admin/organizations" className="text-xs font-semibold text-emerald-600 hover:underline">Manage All</Link>
              </div>
              <div className="divide-y divide-[var(--divider-color)]">
                {(data?.recentOrganizations || []).map((org: any) => (
                  <div key={org.id} className="py-3 flex items-center justify-between">
                    <div>
                      <div className="text-sm font-semibold">{org.name}</div>
                      <div className="text-xs text-[var(--text-muted)]">/{org.slug} · {org.subscriptions?.[0]?.plan?.name || 'Starter'}</div>
                    </div>
                    <StatusBadge status={org.status} />
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 zx-card p-5">
              <h2 className="text-base font-semibold mb-3 flex items-center gap-2"><Activity className="h-4 w-4 text-emerald-600" /> System Health</h2>
              <div className="space-y-2.5 text-xs">
                <div className="rounded-xl border border-[var(--border-color)] p-3 flex justify-between"><span className="text-[var(--text-muted)]">API Status</span><span className="font-bold text-emerald-600 uppercase">{data?.systemHealth?.status || 'OPERATIONAL'}</span></div>
                <div className="rounded-xl border border-[var(--border-color)] p-3 flex justify-between"><span className="text-[var(--text-muted)]">Database</span><span className="font-bold text-emerald-600">{data?.systemHealth?.database || 'Connected'}</span></div>
                <div className="rounded-xl border border-[var(--border-color)] p-3 flex justify-between"><span className="text-[var(--text-muted)]">Contact Requests</span><span className="font-bold">{m.contactRequests ?? 0}</span></div>
              </div>
            </div>
          </div>
        </div>
      )}
    </SuperAdminShell>
  );
}
