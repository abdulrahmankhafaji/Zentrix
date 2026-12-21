'use client';

import React from 'react';
import Link from 'next/link';
import {
  Sparkles, ArrowRight, Check, TrendingUp, Users, GitBranch,
  BarChart3, ShieldCheck, Layers, Zap,
} from 'lucide-react';
import { MarketingShell } from '@/components/layout/marketing-shell';
import { useI18n } from '@/lib/i18n';

const TRUST_LOGOS = ['NOVA TECH', 'GROWTHLY', 'VERTEX', 'CLOUDNEST', 'NEXORA'];

export default function HomePage() {
  const { t } = useI18n();
  return (
    <MarketingShell>
      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-b from-emerald-50/70 via-[var(--bg-main)] to-[var(--bg-main)] dark:from-[#06241d] dark:via-[var(--bg-main)] py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1 text-xs font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t('THE SMARTER WAY TO GROW')}</span>
          </div>
          <h1 className="mt-6 text-4xl sm:text-5xl lg:text-[56px] font-extrabold tracking-tight leading-[1.1] text-[#052E24] dark:text-white">
            {t('Build Stronger Customer Relationships.')}
            <br />
            <span className="text-[#059669] dark:text-[#34D399]">{t('Close More Deals.')}</span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base sm:text-lg text-[var(--text-secondary)]">
            {t('The all-in-one CRM platform built to manage your sales pipeline, track customer engagement, and accelerate business growth.')}
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link href="/register" className="zx-btn-primary px-6 py-3 text-sm">
              <span>{t('Start Free Trial')}</span>
              <ArrowRight className="h-4 w-4 rtl:rotate-180" />
            </Link>
            <Link href="/contact" className="zx-btn-outline px-6 py-3 text-sm">
              {t('Book a Demo')}
            </Link>
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-[var(--text-secondary)]">
            {['14-day free trial', 'No credit card required', 'Setup in 5 mins'].map((item) => (
              <span key={item} className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                {t(item)}
              </span>
            ))}
          </div>

          {/* Crisp Interactive Dashboard Preview Card (built with real components, never a screenshot!) */}
          <div className="mt-12 mx-auto max-w-5xl rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] shadow-soft p-3 sm:p-5 text-start">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="hidden md:flex md:col-span-3 flex-col gap-1.5 rounded-xl bg-[var(--bg-main)] p-3 border border-[var(--divider-color)]">
                <div className="text-xs font-bold tracking-widest text-[#064E3B] dark:text-emerald-300 px-2 pb-2 mb-1 border-b border-[var(--border-color)]">
                  ZENTRIX
                </div>
                {['Dashboard', 'Customers', 'Sales Pipeline', 'Tasks', 'Analytics', 'Team', 'Settings'].map((n, i) => (
                  <div
                    key={n}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                      i === 0 ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {t(n)}
                  </div>
                ))}
              </div>
              <div className="md:col-span-9 space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { l: 'Total Leads', v: '1,284', d: '+12.8%' },
                    { l: 'Active Deals', v: '248', d: '+8.4%' },
                    { l: 'Total Revenue', v: '$84,500', d: '+18.2%' },
                    { l: 'Conversion Rate', v: '32.8%', d: '+4.6%' },
                  ].map((k) => (
                    <div key={k.l} className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] p-3">
                      <div className="text-[11px] text-[var(--text-muted)]">{t(k.l)}</div>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="text-lg font-bold tabular-nums text-[var(--text-primary)]">{k.v}</span>
                        <span className="text-[10px] font-semibold text-emerald-600">{k.d}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] p-4">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-semibold">{t('Revenue Overview')}</span>
                    <span className="text-[11px] text-emerald-600 font-medium">{t('Last 30 Days')}</span>
                  </div>
                  <div className="h-28 flex items-end gap-2">
                    {[34, 48, 42, 61, 55, 74, 68, 86, 78, 92, 88, 100].map((h, i) => (
                      <div key={i} className="flex-1 rounded-t-md bg-gradient-to-t from-[#064E3B] via-[#059669] to-[#34D399]" style={{ height: `${h}%` }} />
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {[
                    { name: 'New Lead', cls: 'bg-blue-500' },
                    { name: 'Contacted', cls: 'bg-purple-500' },
                    { name: 'Qualified', cls: 'bg-teal-500' },
                    { name: 'Proposal', cls: 'bg-amber-500' },
                    { name: 'Negotiation', cls: 'bg-rose-500' },
                    { name: 'Won', cls: 'bg-emerald-500' },
                  ].map((s) => (
                    <span key={s.name} className={`rounded-full px-3 py-1 text-[11px] font-semibold text-white ${s.cls}`}>
                      {t(s.name)}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Trust Bar */}
          <div className="mt-14">
            <p className="text-[11px] font-semibold tracking-widest text-[var(--text-muted)] uppercase">
              {t('TRUSTED BY OVER 10,000+ GROWING BUSINESSES WORLDWIDE')}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-8 sm:gap-14 text-sm font-bold tracking-widest text-slate-400 dark:text-slate-500">
              {TRUST_LOGOS.map((l) => (
                <span key={l} className="inline-flex items-center gap-2">
                  <Zap className="h-4 w-4 text-emerald-500/70" />
                  {l}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Core Features Grid */}
      <section className="py-20 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-3xl font-bold text-[var(--text-primary)]">{t('Everything You Need to Manage Your Customers')}</h2>
          <p className="mt-3 text-[var(--text-secondary)]">
            {t('One connected platform for your entire sales operation. Streamline pipelines, automate workflows, and empower your team.')}
          </p>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[
            { icon: Users, title: 'Leads & Contacts', desc: 'Capture, score, assign, and convert qualified leads into long-term customer relationships.' },
            { icon: GitBranch, title: 'Sales Pipeline', desc: 'Drag-and-drop Kanban boards with live deal probability, stage totals, and instant persistence.' },
            { icon: BarChart3, title: 'Sales Analytics', desc: 'Tenant-scoped KPI dashboards, conversion funnels, leaderboards, and safe CSV exports.' },
            { icon: Sparkles, title: 'AI Sales Intelligence', desc: 'Backend-secured deal risk analysis, follow-up recommendations, and usage governance.' },
            { icon: ShieldCheck, title: 'Roles & Permissions', desc: 'Enforced backend RBAC matrix with 6 built-in roles, custom roles, and full audit trails.' },
            { icon: Layers, title: 'Multi-Tenant Workspaces', desc: 'Complete organization isolation, workspace switching, and separate Super Admin console.' },
          ].map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="zx-card p-6 hover:border-emerald-500/40 transition">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                  <Icon className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-base font-semibold text-[var(--text-primary)]">{t(f.title)}</h3>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Final CTA */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 pb-20">
        <div
          className="rounded-2xl p-10 sm:p-14 text-center text-white relative overflow-hidden"
          style={{ backgroundImage: 'url(/images/backgrounds/cta-emerald.svg)', backgroundSize: 'cover' }}
        >
          <h2 className="text-3xl font-bold">{t('Ready to Transform Your Sales Operation?')}</h2>
          <p className="mt-3 text-emerald-100/90 max-w-xl mx-auto">
            {t('Get started with ZENTRIX CRM today. No credit card required, 14-day free trial.')}
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link href="/register" className="rounded-lg bg-white px-6 py-3 text-sm font-semibold text-[#064E3B] hover:bg-emerald-50 transition">
              {t('Start Free Trial')}
            </Link>
            <Link href="/contact" className="rounded-lg border border-white/40 bg-white/10 px-6 py-3 text-sm font-semibold text-white hover:bg-white/20 transition">
              {t('Schedule a Demo')}
            </Link>
          </div>
          <div className="mt-4 inline-flex items-center gap-1.5 text-xs text-emerald-100/80">
            <TrendingUp className="h-3.5 w-3.5" />
            <span>{t('Setup in 5 mins')}</span>
          </div>
        </div>
      </section>
    </MarketingShell>
  );
}
