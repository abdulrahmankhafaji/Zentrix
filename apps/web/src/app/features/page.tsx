'use client';

import React from 'react';
import Link from 'next/link';
import {
  Sparkles, Check, Users, Contact, GitBranch, CheckSquare,
  UsersRound, BarChart3, Layers, ShieldCheck, CreditCard,
} from 'lucide-react';
import { MarketingShell } from '@/components/layout/marketing-shell';
import { useI18n } from '@/lib/i18n';

const FEATURES = [
  { icon: Users, title: 'Lead Management', desc: 'Capture and qualify leads effortlessly with scoring and routing.', bullets: ['Automated lead scoring', 'Instant routing to reps', 'Source tracking'] },
  { icon: Contact, title: 'Contact Management', desc: 'Unified 360° customer profiles linked to companies and deals.', bullets: ['Interaction timeline', 'Custom tags & types', 'Company relationships'] },
  { icon: GitBranch, title: 'Sales Pipeline Kanban', desc: 'Visual pipeline with smooth drag-and-drop stage progression.', bullets: ['7 configurable stages', 'Weighted revenue forecasts', 'Deal velocity alerts'] },
  { icon: CheckSquare, title: 'Task & Calendar', desc: 'Stay ahead of every follow-up, demo, and renewal deadline.', bullets: ['Overdue alerts', 'Shared monthly calendar', 'Linked CRM records'] },
  { icon: UsersRound, title: 'Team Collaboration', desc: 'Organize sales pods, leads, targets, and secure invitations.', bullets: ['Role-based access', 'Performance leaderboards', 'Crypto invite tokens'] },
  { icon: BarChart3, title: 'Sales Analytics', desc: 'Real-time tenant-scoped reports powered by live aggregations.', bullets: ['Revenue over time', 'Conversion funnel', 'Safe CSV exports'] },
  { icon: Sparkles, title: 'AI Assistant', desc: 'Predictive deal risk signals and recommended next actions.', bullets: ['At-risk deal alerts', 'Saved strategic insights', 'Quota & cost controls'] },
  { icon: Layers, title: 'Multi-Tenant Workspaces', desc: 'Strict organization isolation across regional hubs and teams.', bullets: ['Zero cross-tenant leakage', 'Workspace switching', 'Separate Super Admin'] },
  { icon: CreditCard, title: 'Subscription & Security', desc: 'Entitlement-enforced plans, audit logs, and tokenized billing.', bullets: ['Granular RBAC matrix', 'Append-only audit logs', 'PCI-safe tokenization'] },
];

export default function FeaturesPage() {
  const { t } = useI18n();
  return (
    <MarketingShell>
      <section className="py-16 sm:py-20 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-semibold uppercase text-emerald-700 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" /> {t('Features')}
          </span>
          <h1 className="mt-4 text-4xl font-extrabold text-[var(--text-primary)]">{t('Everything You Need to Manage Your Customers')}</h1>
          <p className="mt-3 text-[var(--text-secondary)]">
            {t('One connected platform for your entire sales operation. Streamline pipelines, automate workflows, and empower your team.')}
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link href="/register" className="zx-btn-primary">{t('Start Free Trial')}</Link>
            <Link href="/contact" className="zx-btn-outline">{t('Watch 2-Min Demo')}</Link>
          </div>
        </div>

        <div className="mt-14 grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="zx-card p-6 flex flex-col justify-between hover:border-emerald-500/50 transition">
                <div>
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                    <Icon className="h-5 w-5" />
                  </span>
                  <h3 className="mt-4 text-lg font-semibold text-[var(--text-primary)]">{t(f.title)}</h3>
                  <p className="mt-1.5 text-sm text-[var(--text-secondary)]">{f.desc}</p>
                  <ul className="mt-4 space-y-2 text-xs text-[var(--text-secondary)]">
                    {f.bullets.map((b) => (
                      <li key={b} className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            );
          })}
        </div>

        <div
          className="mt-16 rounded-2xl p-10 text-center text-white"
          style={{ backgroundImage: 'url(/images/backgrounds/cta-emerald.svg)', backgroundSize: 'cover' }}
        >
          <h2 className="text-2xl sm:text-3xl font-bold">{t('Ready to Transform Your Sales Operation?')}</h2>
          <p className="mt-2 text-sm text-emerald-100/90">{t('Get started with ZENTRIX CRM today. No credit card required, 14-day free trial.')}</p>
          <div className="mt-6 flex justify-center gap-3">
            <Link href="/register" className="rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-[#064E3B]">{t('Start Free Trial')}</Link>
            <Link href="/contact" className="rounded-lg border border-white/40 px-5 py-2.5 text-sm font-semibold text-white">{t('Schedule a Demo')}</Link>
          </div>
        </div>
      </section>
    </MarketingShell>
  );
}
