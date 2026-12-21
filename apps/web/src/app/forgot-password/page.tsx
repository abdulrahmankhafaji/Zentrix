'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Mail, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { ZentrixLogo, LanguageToggle } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';

export default function ForgotPasswordPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await apiFetch('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
      setSent(true);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[var(--bg-card)]">
      <div className="flex flex-col justify-between p-6 sm:p-10">
        <div className="flex justify-between items-center">
          <Link href="/"><ZentrixLogo size="sm" /></Link>
          <LanguageToggle />
        </div>
        <div className="mx-auto w-full max-w-sm text-center">
          <div className="flex justify-center mb-5"><ZentrixLogo layout="stacked" size="md" /></div>
          {sent ? (
            <div className="space-y-4">
              <CheckCircle2 className="h-12 w-12 text-emerald-600 mx-auto" />
              <h1 className="text-xl font-bold">{t('Forgot Your Password?')}</h1>
              <p className="text-sm text-[var(--text-secondary)]">If an account exists for that email address, a password reset link has been prepared.</p>
              <Link href="/login" className="zx-btn-primary w-full">{t('Back to Sign In')}</Link>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4 text-start">
              <div className="text-center">
                <h1 className="text-2xl font-bold">{t('Forgot Your Password?')}</h1>
                <p className="mt-1.5 text-sm text-[var(--text-secondary)]">{t("Enter your email address and we'll send you a password reset link.")}</p>
              </div>
              <div>
                <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Work Email')}</label>
                <div className="relative mt-1">
                  <Mail className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
                  <input required type="email" className="zx-input ps-9" placeholder="Enter your work email" value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
              </div>
              <button type="submit" disabled={loading} className="zx-btn-primary w-full py-2.5">{t('Send Reset Link')}</button>
              <Link href="/login" className="inline-flex w-full items-center justify-center gap-1.5 text-xs font-medium text-emerald-600 hover:underline pt-1">
                <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" /> {t('Back to Sign In')}
              </Link>
            </form>
          )}
        </div>
        <div className="text-xs text-[var(--text-muted)]">© 2026 ZENTRIX CRM</div>
      </div>
      <div className="hidden lg:flex items-center justify-center p-12 text-white" style={{ backgroundImage: 'url(/images/backgrounds/auth-emerald-wave.svg)', backgroundSize: 'cover' }}>
        <div className="rounded-2xl border border-white/15 bg-white/10 backdrop-blur-md p-10 text-center space-y-3">
          <ZentrixLogo variant="light" layout="stacked" size="md" />
          <p className="text-sm text-emerald-100/85">{t('Manage Relationships. Drive Growth.')}</p>
        </div>
      </div>
    </div>
  );
}
