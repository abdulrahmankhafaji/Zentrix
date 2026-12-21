'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid,
  PieChart, Pie, Cell, BarChart, Bar,
} from 'recharts';
import {
  TrendingUp, Briefcase, DollarSign, Percent, Plus, CheckCircle2,
  UserPlus, Phone, Mail, Clock, ArrowRight,
} from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { KpiCard, LoadingState, ErrorState, StatusBadge, AvatarChip } from '@/components/ui/primitives';
import { apiFetch, formatCurrency } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { RequirePerm } from '@/components/RequirePerm';

// Trends are only shown when the API could compute a real comparison; otherwise
// the card says so instead of inventing a percentage.
function trendLabel(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'no previous-period data';
  return `${value > 0 ? '+' : ''}${value}% vs previous period`;
}

const PIE_COLORS = ['#3B82F6', '#8B5CF6', '#14B8A6', '#F59E0B', '#F43F5E', '#10B981', '#EF4444'];

function DashboardPageInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [range, setRange] = useState('30d');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['dashboard', range],
    queryFn: () => apiFetch<any>(`/analytics/dashboard?range=${range}`),
  });

  const completeTask = useMutation({
    mutationFn: (id: string) => apiFetch(`/tasks/${id}/complete`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Task completed');
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const m = data?.metrics || {};
  const stages: any[] = data?.stageSummary || [];
  const revSeries: any[] = data?.revenueSeries || [];
  const activities: any[] = data?.recentActivities || [];
  const tasks: any[] = data?.upcomingTasks || [];

  return (
    <DashboardShell>
      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={(error as Error).message} onRetry={() => refetch()} />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-[var(--text-primary)]">{t('Welcome back')} 👋</h1>
              <p className="text-sm text-[var(--text-secondary)] mt-0.5">{t("Here's what's happening with your sales today.")}</p>
            </div>
            <div className="flex items-center gap-2">
              <select className="zx-input w-40 py-2" value={range} onChange={(e) => setRange(e.target.value)}>
                <option value="7d">{t('Last 7 Days')}</option>
                <option value="30d">{t('Last 30 Days')}</option>
                <option value="90d">{t('Last 90 Days')}</option>
                <option value="1y">{t('This Year')}</option>
              </select>
              <Link href="/leads?new=1" className="zx-btn-primary">
                <Plus className="h-4 w-4" />
                <span>{t('Add Lead')}</span>
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <KpiCard label={t('Total Leads')} value={String(m.totalLeads ?? 0)} trend={trendLabel(data?.trends?.leads)} icon={TrendingUp} tone="emerald" />
            <KpiCard label={t('Active Deals')} value={String(m.activeDeals ?? 0)} trend={trendLabel(data?.trends?.activeDeals)} icon={Briefcase} tone="blue" />
            <KpiCard label={t('Total Revenue')} value={formatCurrency(m.totalRevenue ?? 0)} trend={trendLabel(data?.trends?.revenue)} icon={DollarSign} tone="emerald" />
            <KpiCard label={t('Conversion Rate')} value={`${m.conversionRate ?? 0}%`} trend={trendLabel(data?.trends?.conversion)} icon={Percent} tone="purple" />
          </div>

          <div className="grid lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 zx-card p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">{t('Revenue Overview')}</h2>
                  <p className="text-xs text-[var(--text-muted)]">{t('Current vs previous period')}</p>
                </div>
                <span className="text-sm font-bold text-emerald-600 tabular-nums">{formatCurrency(m.totalPipelineValue ?? 0)} {t('pipeline')}</span>
              </div>
              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={revSeries}>
                    <defs>
                      <linearGradient id="zxRevGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#059669" stopOpacity={0.32} />
                        <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                    <Tooltip formatter={(val: any) => formatCurrency(Number(val))} contentStyle={{ borderRadius: 10, border: '1px solid #E2E8F0', fontSize: 12 }} />
                    <Area type="monotone" dataKey="previous" stroke="#94A3B8" strokeDasharray="4 4" strokeWidth={1.5} fill="transparent" />
                    <Area type="monotone" dataKey="current" stroke="#059669" strokeWidth={2.5} fillOpacity={1} fill="url(#zxRevGrad)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-4 zx-card p-5 flex flex-col">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">{t('Deals by Stage')}</h2>
              <p className="text-xs text-[var(--text-muted)] mb-2">{t('Pipeline distribution')}</p>
              <div className="h-44 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={stages} dataKey="count" nameKey="name" innerRadius={48} outerRadius={72} paddingAngle={3}>
                      {stages.map((st: any, idx: number) => (
                        <Cell key={idx} fill={st.color || PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 space-y-1.5 text-xs">
                {stages.slice(0, 5).map((s: any, idx: number) => (
                  <div key={s.name} className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-[var(--text-secondary)]">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.color || PIE_COLORS[idx % PIE_COLORS.length] }} />
                      {t(s.name)}
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--text-primary)]">{formatCurrency(s.value)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 zx-card p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">{t('Stage Value Breakdown')}</h2>
                <Link href="/pipeline" className="text-xs font-semibold text-emerald-600 inline-flex items-center gap-1 hover:underline">
                  {t('View All')} <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
                </Link>
              </div>
              <div className="h-56 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stages}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                    <Tooltip formatter={(val: any) => formatCurrency(Number(val))} contentStyle={{ borderRadius: 10, fontSize: 12 }} />
                    <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                      {stages.map((st: any, idx: number) => (
                        <Cell key={idx} fill={st.color || '#059669'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-4 zx-card p-5 space-y-3">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">{t('Quick Actions')}</h2>
              {[
                { href: '/leads?new=1', label: 'Add New Lead', icon: UserPlus, cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' },
                { href: '/pipeline', label: 'Open Sales Pipeline', icon: Briefcase, cls: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' },
                { href: '/tasks', label: 'Schedule Follow-Up', icon: Clock, cls: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300' },
                { href: '/ai-assistant', label: 'Ask AI Sales Assistant', icon: Mail, cls: 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300' },
              ].map((qa) => {
                const Icon = qa.icon;
                return (
                  <Link key={qa.href} href={qa.href} className="flex items-center justify-between rounded-xl border border-[var(--border-color)] p-3 hover:border-emerald-500/40 hover:bg-[var(--bg-secondary)] transition">
                    <div className="flex items-center gap-3">
                      <span className={`h-9 w-9 rounded-lg flex items-center justify-center ${qa.cls}`}>
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="text-sm font-medium text-[var(--text-primary)]">{t(qa.label)}</span>
                    </div>
                    <ArrowRight className="h-4 w-4 text-[var(--text-muted)] rtl:rotate-180" />
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 zx-card p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">{t('Recent Activity')}</h2>
                <Link href="/activities" className="text-xs font-semibold text-emerald-600 hover:underline">{t('View All')}</Link>
              </div>
              <div className="divide-y divide-[var(--divider-color)]">
                {activities.map((a: any) => (
                  <div key={a.id} className="py-3 flex items-start gap-3">
                    <AvatarChip name={a.actorName || 'System'} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[var(--text-primary)] truncate">{a.summary || a.action}</p>
                      <p className="text-xs text-[var(--text-secondary)] truncate">{a.actorName} · {a.entityType}</p>
                    </div>
                    <StatusBadge status={a.action} />
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 zx-card p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">{t('Upcoming Tasks')}</h2>
                <Link href="/tasks" className="text-xs font-semibold text-emerald-600 hover:underline">{t('View All')}</Link>
              </div>
              <div className="space-y-2.5">
                {tasks.map((task: any) => (
                  <div key={task.id} className="flex items-start gap-3 rounded-xl border border-[var(--border-color)] p-3">
                    <button
                      type="button"
                      onClick={() => completeTask.mutate(task.id)}
                      className="mt-0.5 text-[var(--text-muted)] hover:text-emerald-600"
                      title="Mark completed"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[var(--text-primary)] truncate">{task.title}</p>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                        <StatusBadge status={task.priority} />
                        <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" /> {task.dueAt ? new Date(task.dueAt).toLocaleDateString() : '—'}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </DashboardShell>
  );
}

export default function DashboardPage() {
  return (
    <RequirePerm perm="dashboard.view">
      <DashboardPageInner />
    </RequirePerm>
  );
}
