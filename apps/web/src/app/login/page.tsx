'use client';

import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Mail, ArrowRight, Loader2 } from 'lucide-react';
import { ZentrixLogo, LanguageToggle } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';

function LoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch<{ redirectTo: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, rememberMe }),
      });
      toast.success(t('Welcome Back'));
      const next = params.get('next');
      const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : res.redirectTo || '/dashboard';
      router.push(safeNext);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[var(--bg-card)]">
      {/* Left Form Panel */}
      <div className="flex flex-col justify-between p-6 sm:p-10">
        <div className="flex items-center justify-between">
          <Link href="/"><ZentrixLogo size="sm" /></Link>
          <LanguageToggle />
        </div>
        <div className="mx-auto w-full max-w-sm my-8">
          <div className="text-center mb-7">
            <div className="flex justify-center mb-4">
              <ZentrixLogo layout="stacked" size="md" />
            </div>
            <h1 className="text-2xl font-bold text-[#064E3B] dark:text-white">{t('Welcome Back')}</h1>
            <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
              {t('Enter your credentials to access your ZENTRIX CRM account')}
            </p>
          </div>
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Work Email')}</label>
              <div className="relative mt-1">
                <Mail className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]" />
                <input type="email" required className="zx-input ps-9" placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Password')}</label>
              <div className="relative mt-1">
                <input type={showPw ? 'text' : 'password'} required className="zx-input pe-10" placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} />
                <button type="button" onClick={() => setShowPw(!showPw)} className="absolute end-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-label="Toggle password visibility">
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between text-xs">
              <label className="inline-flex items-center gap-2 text-[var(--text-secondary)] cursor-pointer">
                <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
                {t('Remember me')}
              </label>
              <Link href="/forgot-password" className="font-medium text-emerald-600 hover:underline">
                {t('Forgot password?')}
              </Link>
            </div>
            <button type="submit" disabled={loading} className="zx-btn-primary w-full py-2.5">
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{t('Sign In')}</span>
              <ArrowRight className="h-4 w-4 rtl:rotate-180" />
            </button>
          </form>

          {/* Local dev quick reference note */}
          <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-[11px] text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <div className="font-semibold mb-1">Dev Accounts (see docs/development-accounts.md)</div>
            <div>Owner: <code>alex@zentrix.example.com</code></div>
            <div>Super Admin: <code>superadmin@zentrix.example.com</code></div>
            <div>Viewer (RBAC test): <code>olivia@zentrix.example.com</code></div>
            <div className="mt-1 opacity-80">Password: <code>ZentrixDemo!2026</code></div>
          </div>

          <p className="mt-5 text-center text-xs text-[var(--text-secondary)]">
            {t("Don't have an account?")}{' '}
            <Link href="/register" className="font-semibold text-emerald-600 hover:underline">
              {t('Create an account')}
            </Link>
          </p>
        </div>
        <div className="text-xs text-[var(--text-muted)] flex items-center justify-between">
          <span>© 2026 ZENTRIX CRM. {t('All rights reserved.')}</span>
        </div>
      </div>

      {/* Right Deep Emerald Showcase Panel */}
      <div
        className="hidden lg:flex flex-col justify-center p-12 text-white relative overflow-hidden"
        style={{ backgroundImage: 'url(/images/backgrounds/auth-emerald-wave.svg)', backgroundSize: 'cover' }}
      >
        <div className="max-w-lg mx-auto">
          <div className="inline-flex rounded-xl border border-white/15 bg-white/10 backdrop-blur px-3.5 py-2 mb-8">
            <ZentrixLogo variant="light" size="sm" />
          </div>
          <h2 className="text-4xl font-extrabold leading-tight">
            {t('Your Business. Your Growth.')}
            <br />
            <span className="text-[#34D399]">{t('One Platform.')}</span>
          </h2>
          <p className="mt-4 text-emerald-100/80 text-sm">
            {t('The complete CRM solution to manage relationships, streamline pipelines, and accelerate revenue growth.')}
          </p>
          {/* Floating Dark Glass Preview */}
          <div className="mt-10 rounded-2xl border border-emerald-300/20 bg-[#04241b]/80 backdrop-blur-md p-5 shadow-2xl -rotate-1">
            <div className="grid grid-cols-3 gap-3 mb-4">
              {[
                { l: 'Total Customers', v: '1,248', d: '+12.5%' },
                { l: 'Active Deals', v: '248', d: '+18.7%' },
                { l: 'Total Revenue', v: '$84,500', d: '+22.1%' },
              ].map((m) => (
                <div key={m.l} className="rounded-xl border border-white/10 bg-white/5 p-3">
                  <div className="text-[10px] text-emerald-200/70">{m.l}</div>
                  <div className="text-lg font-bold mt-1">{m.v}</div>
                  <div className="text-[10px] text-[#34D399]">{m.d}</div>
                </div>
              ))}
            </div>
            <div className="h-24 flex items-end gap-1.5">
              {[25, 35, 42, 38, 52, 60, 74, 65, 84, 90].map((h, i) => (
                <div key={i} className="flex-1 rounded-t bg-gradient-to-t from-emerald-600/40 to-[#34D399]" style={{ height: `${h}%` }} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginInner />
    </Suspense>
  );
}
