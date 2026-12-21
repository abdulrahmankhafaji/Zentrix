'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Trash2, ArrowRight, ArrowLeft } from 'lucide-react';
import { ZentrixLogo, LanguageToggle } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';

const STEPS = ['Company Information', 'Workspace', 'Your Role', 'Invite Team'];

export default function OnboardingPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    organizationName: '',
    industry: 'Technology & Software',
    website: '',
    companySize: '51-200 Employees',
    country: 'United States',
    timezone: 'UTC',
    workspaceName: 'Main Workspace',
    workspaceSlug: 'main-workspace',
    workspaceDescription: '',
    userRole: 'Founder / Owner',
    invitations: [{ email: '', role: 'Sales Representative' }],
  });

  const submit = async () => {
    setLoading(true);
    try {
      const validInvites = form.invitations.filter((i) => i.email.trim());
      await apiFetch('/auth/onboarding', {
        method: 'POST',
        body: JSON.stringify({ ...form, invitations: validInvites }),
      });
      toast.success('Organization & workspace initialized!');
      router.push('/dashboard');
    } catch (err: any) {
      // The API provisions an organization at registration, so this screen is
      // only for accounts that still have none. Anything else continues to the
      // dashboard instead of leaving the user stuck on a dead-end step.
      if (err?.statusCode === 409) {
        toast.success('Your organization is already set up.');
        router.push('/dashboard');
        return;
      }
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-main)]">
      <header className="h-16 border-b border-[var(--border-color)] bg-[var(--bg-card)] px-6 flex items-center justify-between">
        <Link href="/"><ZentrixLogo size="sm" /></Link>
        <div className="flex items-center gap-3">
          <LanguageToggle />
          <Link href="/contact" className="text-xs text-[var(--text-secondary)] hover:text-emerald-600">Contact Support</Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="zx-card w-full max-w-3xl p-6 sm:p-8">
          <span className="inline-block rounded-full bg-emerald-50 text-emerald-700 px-3 py-0.5 text-[11px] font-semibold dark:bg-emerald-950/60 dark:text-emerald-300">
            STEP {step + 1} OF 4
          </span>
          <h1 className="mt-2 text-2xl font-bold text-[var(--text-primary)]">{t('Set up your organization')}</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{t('Enter your company details to initialize your ZENTRIX CRM workspace.')}</p>

          {/* Progress Stepper */}
          <div className="mt-6 grid grid-cols-4 gap-2 pb-6 border-b border-[var(--divider-color)]">
            {STEPS.map((s, i) => (
              <div key={s} className={`text-center pb-2 border-b-2 transition ${i === step ? 'border-[#059669]' : i < step ? 'border-emerald-400' : 'border-transparent'}`}>
                <span className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold mb-1 ${i <= step ? 'bg-[#059669] text-white' : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'}`}>
                  {i + 1}
                </span>
                <span className="text-[11px] font-medium text-[var(--text-secondary)] hidden sm:inline">{t(s)}</span>
              </div>
            ))}
          </div>

          <div className="mt-6 min-h-[220px]">
            {step === 0 && (
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium text-[var(--text-secondary)]">Organization Name *</label>
                  <input required className="zx-input mt-1" value={form.organizationName} onChange={(e) => setForm({ ...form, organizationName: e.target.value })} placeholder="Acme Corporation" />
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Industry')}</label>
                  <select className="zx-input mt-1" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })}>
                    <option>Technology & Software</option>
                    <option>Financial Services</option>
                    <option>Digital Marketing</option>
                    <option>Real Estate</option>
                    <option>E-Commerce</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Website')}</label>
                  <input className="zx-input mt-1" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="https://example.com" />
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Company Size')}</label>
                  <select className="zx-input mt-1" value={form.companySize} onChange={(e) => setForm({ ...form, companySize: e.target.value })}>
                    <option>1-10 Employees</option>
                    <option>11-50 Employees</option>
                    <option>51-200 Employees</option>
                    <option>200+ Employees</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Country')}</label>
                  <input className="zx-input mt-1" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} />
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Time Zone')}</label>
                  <select className="zx-input mt-1" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
                    <option>UTC</option>
                    <option>Africa/Cairo</option>
                    <option>America/New_York</option>
                    <option>Europe/London</option>
                    <option>Asia/Dubai</option>
                  </select>
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="space-y-4">
                <div>
                  <label className="text-xs font-medium text-[var(--text-secondary)]">Workspace Name *</label>
                  <input className="zx-input mt-1" value={form.workspaceName} onChange={(e) => setForm({ ...form, workspaceName: e.target.value, workspaceSlug: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-') })} />
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--text-secondary)]">Workspace Slug</label>
                  <input className="zx-input mt-1" value={form.workspaceSlug} onChange={(e) => setForm({ ...form, workspaceSlug: e.target.value })} />
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Description')}</label>
                  <textarea rows={3} className="zx-input mt-1" value={form.workspaceDescription} onChange={(e) => setForm({ ...form, workspaceDescription: e.target.value })} placeholder="Regional sales & operations workspace" />
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="grid sm:grid-cols-2 gap-3">
                {['Founder / Owner', 'Sales Manager', 'Sales Representative', 'Administrator', 'Other'].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setForm({ ...form, userRole: r })}
                    className={`rounded-xl border p-4 text-start text-sm font-medium transition ${
                      form.userRole === r ? 'border-[#059669] bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200' : 'border-[var(--border-color)] hover:bg-[var(--bg-secondary)]'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}

            {step === 3 && (
              <div className="space-y-3">
                {form.invitations.map((inv, idx) => (
                  <div key={idx} className="flex gap-2">
                    <input type="email" className="zx-input flex-1" placeholder="teammate@company.com" value={inv.email} onChange={(e) => {
                      const next = [...form.invitations]; next[idx].email = e.target.value; setForm({ ...form, invitations: next });
                    }} />
                    <select className="zx-input w-44" value={inv.role} onChange={(e) => {
                      const next = [...form.invitations]; next[idx].role = e.target.value; setForm({ ...form, invitations: next });
                    }}>
                      <option>Sales Representative</option>
                      <option>Sales Manager</option>
                      <option>Admin</option>
                      <option>Viewer</option>
                    </select>
                    {form.invitations.length > 1 && (
                      <button type="button" onClick={() => setForm({ ...form, invitations: form.invitations.filter((_, i) => i !== idx) })} className="zx-btn-outline px-2.5">
                        <Trash2 className="h-4 w-4 text-rose-500" />
                      </button>
                    )}
                  </div>
                ))}
                <button type="button" onClick={() => setForm({ ...form, invitations: [...form.invitations, { email: '', role: 'Sales Representative' }] })} className="zx-btn-outline text-xs">
                  <Plus className="h-3.5 w-3.5" /> Add Another Member
                </button>
              </div>
            )}
          </div>

          <div className="mt-8 pt-4 border-t border-[var(--divider-color)] flex justify-between">
            <button type="button" disabled={step === 0} onClick={() => setStep(step - 1)} className="zx-btn-outline">
              <ArrowLeft className="h-4 w-4 rtl:rotate-180" /> {t('Back')}
            </button>
            {step < 3 ? (
              <button type="button" onClick={() => {
                if (step === 0 && form.organizationName.trim().length < 2) return toast.error('Organization Name is required');
                setStep(step + 1);
              }} className="zx-btn-primary">
                <span>{t('Continue')}</span>
                <ArrowRight className="h-4 w-4 rtl:rotate-180" />
              </button>
            ) : (
              <button type="button" disabled={loading} onClick={submit} className="zx-btn-primary">
                {loading ? t('Loading...') : t('Launch Workspace')}
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
