'use client';

import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { AvatarChip, LanguageToggle, ThemeToggle, LoadingState } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';

export default function ProfileSettingsPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data: me, isLoading } = useQuery({ queryKey: ['me'], queryFn: () => apiFetch<any>('/auth/me') });
  const [form, setForm] = useState({ firstName: '', lastName: '', jobTitle: '', phone: '', timezone: 'UTC' });
  // Two-factor enrolment state (the API has supported this since the security work).
  const [tf, setTf] = useState<{ secret: string; otpauthUrl: string; recoveryCodes: string[] } | null>(null);
  const [tfPassword, setTfPassword] = useState('');
  const [tfCode, setTfCode] = useState('');

  useEffect(() => {
    if (me?.user) setForm({ firstName: me.user.firstName || '', lastName: me.user.lastName || '', jobTitle: me.user.jobTitle || '', phone: me.user.phone || '', timezone: me.user.timezone || 'UTC' });
  }, [me]);

  const { data: twoFactor, refetch: refetchTwoFactor } = useQuery({
    queryKey: ['2fa-status'],
    queryFn: () => apiFetch<any>('/auth/2fa/status'),
  });

  const startTwoFactor = useMutation({
    mutationFn: () => apiFetch<any>('/auth/2fa/setup', { method: 'POST', body: JSON.stringify({ password: tfPassword }) }),
    onSuccess: (res) => { setTf(res); setTfPassword(''); },
    onError: (e: any) => toast.error(e.message),
  });

  const enableTwoFactor = useMutation({
    mutationFn: () => apiFetch('/auth/2fa/enable', { method: 'POST', body: JSON.stringify({ code: tfCode }) }),
    onSuccess: () => {
      toast.success('Two-factor authentication enabled');
      setTf(null); setTfCode('');
      refetchTwoFactor();
      qc.invalidateQueries({ queryKey: ['auth-me'] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const disableTwoFactor = useMutation({
    mutationFn: () => apiFetch('/auth/2fa/disable', { method: 'POST', body: JSON.stringify({ password: tfPassword, code: tfCode }) }),
    onSuccess: () => {
      toast.success('Two-factor authentication disabled');
      setTfPassword(''); setTfCode('');
      refetchTwoFactor();
      qc.invalidateQueries({ queryKey: ['auth-me'] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const save = useMutation({
    mutationFn: () => apiFetch('/auth/profile', { method: 'PATCH', body: JSON.stringify(form) }),
    onSuccess: () => { toast.success('Profile updated'); qc.invalidateQueries({ queryKey: ['me'] }); },
  });

  return (
    <DashboardShell>
      {isLoading ? <LoadingState /> : (
        <div className="space-y-6 max-w-4xl">
          {/* Geometric Emerald Banner */}
          <div className="zx-card overflow-hidden">
            <div className="h-32 w-full" style={{ backgroundImage: 'url(/images/backgrounds/profile-banner.svg)', backgroundSize: 'cover' }} />
            <div className="px-6 pb-5 -mt-10 flex flex-wrap items-end justify-between gap-4">
              <div className="flex items-end gap-4">
                <div className="ring-4 ring-[var(--bg-card)] rounded-full">
                  <AvatarChip name={`${me.user.firstName} ${me.user.lastName}`} size="lg" />
                </div>
                <div className="pb-1">
                  <h1 className="text-xl font-bold">{me.user.firstName} {me.user.lastName}</h1>
                  <p className="text-xs text-[var(--text-secondary)]">{me.user.email} · {me.activeOrganization?.role}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 pb-1">
                <LanguageToggle />
                <ThemeToggle />
              </div>
            </div>
          </div>

          <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="zx-card p-6 space-y-4">
            <h2 className="text-base font-semibold">{t('Profile Settings')}</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div><label className="text-xs font-medium">{t('First Name')}</label><input required className="zx-input mt-1" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} /></div>
              <div><label className="text-xs font-medium">{t('Last Name')}</label><input required className="zx-input mt-1" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></div>
              <div><label className="text-xs font-medium">{t('Job Title')}</label><input className="zx-input mt-1" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} /></div>
              <div><label className="text-xs font-medium">{t('Phone')}</label><input className="zx-input mt-1" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            </div>
            <button type="submit" disabled={save.isPending} className="zx-btn-primary">{t('Save')}</button>
          </form>

          <div className="zx-card p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold">Two-factor authentication</h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {twoFactor?.enabled
                    ? 'On — a code from your authenticator app is required at sign-in.'
                    : 'Off — a password alone signs you in.'}
                </p>
              </div>
              <span className={`text-xs font-semibold rounded-full px-2.5 py-0.5 border ${twoFactor?.enabled ? 'text-emerald-700 border-emerald-200 bg-emerald-50' : 'text-[var(--text-muted)] border-[var(--border-color)]'}`}>
                {twoFactor?.enabled ? 'Enabled' : 'Disabled'}
              </span>
            </div>

            {!twoFactor?.enabled && !tf && (
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[220px]">
                  <label className="text-xs font-medium">Confirm your password to start</label>
                  <input type="password" className="zx-input mt-1" value={tfPassword} onChange={(e) => setTfPassword(e.target.value)} />
                </div>
                <button type="button" disabled={!tfPassword || startTwoFactor.isPending} onClick={() => startTwoFactor.mutate()} className="zx-btn-primary">
                  Set up 2FA
                </button>
              </div>
            )}

            {tf && (
              <div className="space-y-3">
                <p className="text-xs text-[var(--text-secondary)]">
                  Add this key to your authenticator app, then enter the 6-digit code it shows.
                </p>
                <code className="block rounded-lg bg-[var(--bg-secondary)] px-3 py-2 text-xs break-all">{tf.secret}</code>
                <div className="rounded-lg border border-[var(--border-color)] p-3">
                  <div className="text-xs font-medium mb-1">Recovery codes — store these now, they are shown once</div>
                  <div className="grid grid-cols-2 gap-1 text-xs tabular-nums">
                    {tf.recoveryCodes.map((c) => <span key={c}>{c}</span>)}
                  </div>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <label className="text-xs font-medium">6-digit code</label>
                    <input className="zx-input mt-1 w-40" value={tfCode} onChange={(e) => setTfCode(e.target.value)} inputMode="numeric" />
                  </div>
                  <button type="button" disabled={tfCode.length < 6 || enableTwoFactor.isPending} onClick={() => enableTwoFactor.mutate()} className="zx-btn-primary">
                    Enable
                  </button>
                  <button type="button" onClick={() => { setTf(null); setTfCode(''); }} className="zx-btn-outline">Cancel</button>
                </div>
              </div>
            )}

            {twoFactor?.enabled && (
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[200px]">
                  <label className="text-xs font-medium">Password</label>
                  <input type="password" className="zx-input mt-1" value={tfPassword} onChange={(e) => setTfPassword(e.target.value)} />
                </div>
                <div>
                  <label className="text-xs font-medium">Code</label>
                  <input className="zx-input mt-1 w-36" value={tfCode} onChange={(e) => setTfCode(e.target.value)} />
                </div>
                <button type="button" disabled={!tfPassword || !tfCode || disableTwoFactor.isPending} onClick={() => disableTwoFactor.mutate()} className="zx-btn-danger">
                  Disable 2FA
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </DashboardShell>
  );
}
