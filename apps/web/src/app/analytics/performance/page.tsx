'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { Trophy, Target, Award } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, AvatarChip, LoadingState, ErrorState } from '@/components/ui/primitives';
import { apiFetch, formatCurrency } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { RequirePerm } from '@/components/RequirePerm';

function TeamPerformancePageInner() {
  const { t } = useI18n();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['team-perf'],
    queryFn: () => apiFetch<any>('/analytics/performance'),
  });
  const reps: any[] = data?.salesByEmployee || [];

  return (
    <DashboardShell>
      <PageHeader title={t('Team Performance')} subtitle="Leaderboard, closed-won revenue, win rate, and quota attainment across reps." />
      {isLoading ? <LoadingState /> : error ? <ErrorState message={(error as Error).message} onRetry={() => refetch()} /> : (
        <div className="space-y-6">
          <div className="grid md:grid-cols-3 gap-4">
            {reps.slice(0, 3).map((r: any, idx: number) => (
              <div key={r.name} className="zx-card p-5 flex items-center gap-4">
                <span className={`h-11 w-11 rounded-xl flex items-center justify-center font-bold ${idx === 0 ? 'bg-amber-100 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
                  {idx === 0 ? <Trophy className="h-5 w-5" /> : <Award className="h-5 w-5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">{r.name}</div>
                  <div className="text-xs text-[var(--text-muted)]">{r.dealsWon} won · {r.achievement}% target</div>
                  <div className="text-sm font-bold text-emerald-600 tabular-nums mt-0.5">{formatCurrency(r.revenue)}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="zx-card p-5">
            <h2 className="text-base font-semibold mb-4 flex items-center gap-2"><Target className="h-4 w-4 text-emerald-600" /> Revenue by Sales Rep</h2>
            <div className="h-64 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={reps}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                  <Tooltip formatter={(v: any) => formatCurrency(Number(v))} />
                  <Bar dataKey="revenue" fill="#059669" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="zx-card overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-main)] text-[11px] uppercase text-[var(--text-muted)] border-b border-[var(--border-color)]">
                <tr>
                  <th className="px-5 py-3 text-start">Member</th>
                  <th className="px-5 py-3 text-center">Deals Won</th>
                  <th className="px-5 py-3 text-center">Quota Target</th>
                  <th className="px-5 py-3 text-center">Achievement</th>
                  <th className="px-5 py-3 text-end">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--divider-color)]">
                {reps.map((r: any) => (
                  <tr key={r.name} className="hover:bg-[var(--bg-secondary)]/50">
                    <td className="px-5 py-3 flex items-center gap-2.5 font-medium"><AvatarChip name={r.name} size="sm" />{r.name}</td>
                    <td className="px-5 py-3 text-center tabular-nums">{r.dealsWon}</td>
                    <td className="px-5 py-3 text-center tabular-nums">{formatCurrency(r.target)}</td>
                    <td className="px-5 py-3 text-center tabular-nums font-semibold text-emerald-600">{r.achievement}%</td>
                    <td className="px-5 py-3 text-end font-bold tabular-nums">{formatCurrency(r.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </DashboardShell>
  );
}

export default function TeamPerformancePage() {
  return (
    <RequirePerm perm="analytics.view">
      <TeamPerformancePageInner />
    </RequirePerm>
  );
}
