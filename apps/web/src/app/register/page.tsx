'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, ArrowRight, Loader2 } from 'lucide-react';
import { ZentrixLogo, LanguageToggle } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';

export default function RegisterPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', companyName: '', password: '', confirmPassword: '', terms: true });
  const [loading, setLoading] = useState(false);

  const strength =
    (form.password.length >= 8 ? 1 : 0) +
    (/[A-Z]/.test(form.password) ? 1 : 0) +
    (/[0-9]/.test(form.password) ? 1 : 0) +
    (/[^A-Za-z0-9]/.test(form.password) ? 1 : 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.password !== form.confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }
    setLoading(true);
    try {
      // `terms` is a UI checkbox only; the API rejects unknown fields.
      const { terms, ...payload } = form;
      void terms;
      await apiFetch('/auth/register', { method: 'POST', body: JSON.stringify(payload) });
      // Registration already provisions the organization and its first
      // workspace, so there is nothing left to create here.
      toast.success('Account created!');
      router.push('/dashboard');
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[var(--bg-card)]">
      <div className="flex flex-col justify-between p-6 sm:p-10">
        <div className="flex items-center justify-between">
          <Link href="/"><ZentrixLogo size="sm" /></Link>
          <div className="flex items-center gap-3">
            <LanguageToggle />
            <Link href="/login" className="text-xs font-semibold text-emerald-600 hover:underline">{t('Sign In')}</Link>
          </div>
        </div>
        <div className="mx-auto w-full max-w-md my-6">
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">{t('Create Your ZENTRIX Account')}</h1>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">{t('Join thousands of teams managing relationships and driving business growth. 14-day free trial.')}</p>
          <form onSubmit={submit} className="mt-6 space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-[var(--text-secondary)]">{t('First Name')}</label>
                <input required className="zx-input mt-1" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} placeholder="Alex" />
              </div>
              <div>
                <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Last Name')}</label>
                <input required className="zx-input mt-1" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} placeholder="Morgan" />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Work Email')}</label>
              <input required type="email" className="zx-input mt-1" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="alex@company.com" />
            </div>
            <div>
              <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Company Name')}</label>
              <input required className="zx-input mt-1" value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} placeholder="Zentrix Solutions" />
            </div>
            <div>
              <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Password')}</label>
              <input required type="password" minLength={8} className="zx-input mt-1" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <div className="mt-1.5 flex gap-1">
                {[1, 2, 3, 4].map((i) => (
                  <span key={i} className={`h-1 flex-1 rounded-full ${strength >= i ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-slate-700'}`} />
                ))}
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Confirm Password')}</label>
              <input required type="password" minLength={8} className="zx-input mt-1" value={form.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} />
            </div>
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <input type="checkbox" required checked={form.terms} onChange={(e) => setForm({ ...form, terms: e.target.checked })} className="rounded text-emerald-600" />
              I agree to the Terms of Service and Privacy Policy
            </label>
            <button type="submit" disabled={loading} className="zx-btn-primary w-full py-2.5">
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{t('Create Account')}</span>
              <ArrowRight className="h-4 w-4 rtl:rotate-180" />
            </button>
          </form>
        </div>
        <div className="text-xs text-[var(--text-muted)]">© 2026 ZENTRIX CRM</div>
      </div>

      <div className="hidden lg:flex flex-col justify-center p-12 text-white" style={{ backgroundImage: 'url(/images/backgrounds/auth-emerald-wave.svg)', backgroundSize: 'cover' }}>
        <div className="max-w-md mx-auto space-y-6">
          <ZentrixLogo variant="light" size="md" />
          <h2 className="text-4xl font-extrabold">{t('Built for Business Growth.')}</h2>
          <p className="text-emerald-100/85">{t('Manage Relationships. Drive Growth.')}</p>
          <ul className="space-y-3 text-sm text-emerald-50/90">
            {[
              'Clean & Modern Design — Intuitive customer workflows',
              'Sales Pipeline Tracking — Real-time deal visibility',
              'Actionable Analytics — Full English & Arabic RTL',
            ].map((i) => (
              <li key={i} className="flex items-center gap-2.5"><Check className="h-4 w-4 text-[#34D399]" />{i}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
