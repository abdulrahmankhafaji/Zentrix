'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Check, Minus } from 'lucide-react';
import { MarketingShell } from '@/components/layout/marketing-shell';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export default function PricingPage() {
  const { t } = useI18n();
  const [annual, setAnnual] = useState(false);

  const { data: plans = [] } = useQuery({
    queryKey: ['public-plans'],
    queryFn: () => apiFetch<any[]>('/billing/plans'),
  });

  const rows = [
    { feature: 'Team Members', s: '3', p: '15', e: 'Unlimited' },
    { feature: 'Workspaces', s: '1', p: '5', e: 'Unlimited' },
    { feature: 'Leads Capacity', s: '1,000', p: '10,000', e: 'Unlimited' },
    { feature: 'Sales Pipelines', s: '2', p: '10', e: 'Unlimited' },
    { feature: 'AI Assistant & Insights', s: false, p: true, e: true },
    { feature: 'RBAC & Audit Logs', s: true, p: true, e: true },
    { feature: 'API Access', s: false, p: true, e: true },
    { feature: 'Dedicated Manager', s: false, p: false, e: true },
  ];

  return (
    <MarketingShell>
      <section className="py-16 sm:py-20 mx-auto max-w-6xl px-4 sm:px-6">
        <div className="text-center max-w-2xl mx-auto">
          <h1 className="text-4xl font-extrabold text-[var(--text-primary)]">{t('Simple Pricing That Scales With Your Business')}</h1>
          <p className="mt-3 text-[var(--text-secondary)]">{t('Choose the right plan for your team. Start with a 14-day free trial — no credit card required.')}</p>
          <div className="mt-7 inline-flex items-center gap-3 rounded-full border border-[var(--border-color)] bg-[var(--bg-card)] p-1.5">
            <button
              type="button"
              onClick={() => setAnnual(false)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${!annual ? 'bg-[#059669] text-white' : 'text-[var(--text-secondary)]'}`}
            >
              {t('Monthly')}
            </button>
            <button
              type="button"
              onClick={() => setAnnual(true)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 transition ${annual ? 'bg-[#059669] text-white' : 'text-[var(--text-secondary)]'}`}
            >
              <span>{t('Annually')}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] ${annual ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-700'}`}>
                {t('Save 20%')}
              </span>
            </button>
          </div>
        </div>

        <div className="mt-12 grid md:grid-cols-3 gap-6 items-stretch">
          {plans.map((p: any) => {
            const price = annual ? p.annualPrice : p.monthlyPrice;
            return (
              <div
                key={p.id}
                className={`zx-card p-7 flex flex-col relative ${
                  p.isPopular ? 'border-2 border-[#059669] shadow-soft' : ''
                }`}
              >
                {p.isPopular && (
                  <span className="absolute -top-3 start-1/2 -translate-x-1/2 rounded-full bg-[#059669] px-3 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                    {t('MOST POPULAR')}
                  </span>
                )}
                <h3 className="text-lg font-bold text-[var(--text-primary)]">{p.name}</h3>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">{p.description}</p>
                <div className="mt-5 pb-5 border-b border-[var(--divider-color)]">
                  {p.isCustom ? (
                    <div className="text-3xl font-extrabold text-[var(--text-primary)]">{t('Custom Pricing')}</div>
                  ) : (
                    <div className="flex items-baseline gap-1">
                      <span className="text-4xl font-extrabold tabular-nums text-[var(--text-primary)]">${price}</span>
                      <span className="text-sm text-[var(--text-muted)]">/ {t('Monthly')}</span>
                    </div>
                  )}
                </div>
                <ul className="mt-5 space-y-2.5 text-sm text-[var(--text-secondary)] flex-1">
                  {(p.features || []).map((feat: string) => (
                    <li key={feat} className="flex items-center gap-2">
                      <Check className="h-4 w-4 text-emerald-600 shrink-0" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
                <Link
                  href={p.isCustom ? '/contact' : `/register?plan=${p.slug}`}
                  className={`mt-7 w-full ${p.isPopular ? 'zx-btn-primary' : 'zx-btn-outline'}`}
                >
                  {p.isCustom ? t('Contact Sales') : p.slug === 'starter' ? t('Choose Starter') : t('Choose Professional')}
                </Link>
              </div>
            );
          })}
        </div>

        <div className="mt-16 zx-card overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--divider-color)]">
            <h2 className="text-lg font-bold text-[var(--text-primary)]">{t('Compare Plan Features')}</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-main)] text-xs text-[var(--text-muted)] uppercase">
                <tr>
                  <th className="text-start px-6 py-3 font-semibold">{t('Features')}</th>
                  <th className="text-center px-4 py-3 font-semibold">Starter</th>
                  <th className="text-center px-4 py-3 font-semibold text-emerald-600">Professional</th>
                  <th className="text-center px-4 py-3 font-semibold">Enterprise</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--divider-color)]">
                {rows.map((r) => (
                  <tr key={r.feature}>
                    <td className="px-6 py-3.5 font-medium text-[var(--text-primary)]">{r.feature}</td>
                    {[r.s, r.p, r.e].map((val, i) => (
                      <td key={i} className="px-4 py-3.5 text-center text-[var(--text-secondary)]">
                        {typeof val === 'boolean' ? (
                          val ? <Check className="h-4 w-4 text-emerald-600 mx-auto" /> : <Minus className="h-4 w-4 text-slate-300 mx-auto" />
                        ) : (
                          val
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </MarketingShell>
  );
}
