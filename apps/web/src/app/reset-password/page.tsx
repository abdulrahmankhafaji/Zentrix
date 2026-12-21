'use client';

import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { Check, ArrowLeft } from 'lucide-react';
import { ZentrixLogo, LanguageToggle } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';

function ResetInner() {
  const params = useSearchParams();
  const router = useRouter();
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);

  const checks = [
    { label: 'At least 8 characters', ok: password.length >= 8 },
    { label: 'At least one uppercase letter (A-Z)', ok: /[A-Z]/.test(password) },
    { label: 'At least one lowercase letter (a-z)', ok: /[a-z]/.test(password) },
    { label: 'At least one number (0-9)', ok: /[0-9]/.test(password) },
    { label: 'At least one special character (!@#$%)', ok: /[^A-Za-z0-9]/.test(password) },
  ];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return toast.error('Passwords do not match');
    const token = params.get('token') || '';
    if (!token) return toast.error('Missing reset token in URL');
    setLoading(true);
    try {
      await apiFetch('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password }) });
      toast.success('Password updated. Please sign in.');
      router.push('/login');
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
        <form onSubmit={submit} className="mx-auto w-full max-w-sm space-y-4">
          <Link href="/login" className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-emerald-600">
            <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" /> {t('Back to Sign In')}
          </Link>
          <h1 className="text-2xl font-bold">{t('Create a New Password')}</h1>
          <p className="text-sm text-[var(--text-secondary)]">{t('Set your new password to regain access to your Zentrix CRM account.')}</p>
          <div>
            <label className="text-xs font-medium text-[var(--text-secondary)]">{t('New Password')}</label>
            <input type="password" required className="zx-input mt-1" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <ul className="space-y-1 text-xs">
            {checks.map((c) => (
              <li key={c.label} className={`flex items-center gap-2 ${c.ok ? 'text-emerald-600' : 'text-[var(--text-muted)]'}`}>
                <Check className="h-3.5 w-3.5" /> {c.label}
              </li>
            ))}
          </ul>
          <div>
            <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Confirm Password')}</label>
            <input type="password" required className="zx-input mt-1" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </div>
          <button type="submit" disabled={loading} className="zx-btn-primary w-full py-2.5">{t('Reset Password')}</button>
        </form>
        <div className="text-xs text-[var(--text-muted)]">© 2026 ZENTRIX CRM</div>
      </div>
      <div className="hidden lg:flex flex-col items-center justify-center p-12 text-white" style={{ backgroundImage: 'url(/images/backgrounds/auth-emerald-wave.svg)', backgroundSize: 'cover' }}>
        <ZentrixLogo variant="light" layout="stacked" size="lg" />
        <p className="mt-4 text-sm text-emerald-100/85">Secure. Reliable. Built for Business Growth.</p>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return <Suspense><ResetInner /></Suspense>;
}
