'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard, Building2, CreditCard, ArrowLeft, LogOut, ShieldAlert,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { ZentrixLogo, LanguageToggle, ThemeToggle, AvatarChip } from '@/components/ui/primitives';

export function SuperAdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();

  const { data: me, isLoading, isError } = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => apiFetch('/auth/me'),
    retry: false,
  });

  useEffect(() => {
    if (isError) router.replace('/login?next=/super-admin/dashboard');
  }, [isError, router]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#052E24] text-white">
        <ZentrixLogo variant="light" size="md" />
      </div>
    );
  }

  if (!me?.isPlatformAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-main)] p-6">
        <div className="zx-card max-w-md p-8 text-center space-y-4">
          <ShieldAlert className="h-12 w-12 text-rose-600 mx-auto" />
          <h1 className="text-xl font-bold">{t('Platform Super Admin Access Required')}</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {t('Your account does not have platform-level administrator privileges. Organization roles cannot access this console.', 'حسابك لا يمتلك صلاحيات إدارة المنصة. أدوار المؤسسة العادية لا تسمح بالدخول هنا.')}
          </p>
          <div className="flex gap-2 justify-center">
            <Link href="/dashboard" className="zx-btn-primary">{t('Back')}</Link>
            <Link href="/login" className="zx-btn-outline">{t('Login')}</Link>
          </div>
        </div>
      </div>
    );
  }

  const nav = [
    { href: '/super-admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/super-admin/organizations', label: 'Organizations', icon: Building2 },
    { href: '/super-admin/plans', label: 'Plans & Subscriptions', icon: CreditCard },
  ];

  return (
    <div className="min-h-screen flex bg-[var(--bg-main)]">
      {/* Deep Forest Emerald Sidebar matching Super Admin Mockup */}
      <aside className="hidden md:flex w-64 shrink-0 flex-col bg-[#052E24] text-emerald-50 border-e border-emerald-950 sticky top-0 h-screen">
        <div className="h-16 flex items-center px-5 border-b border-white/10">
          <ZentrixLogo variant="light" size="sm" />
        </div>
        <div className="px-4 pt-5 pb-2 text-[10px] font-semibold uppercase tracking-widest text-emerald-300/60">
          {t('Super Admin')}
        </div>
        <nav className="flex-1 px-3 space-y-1">
          {nav.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-[#6EE7B7] text-[#052E24] font-semibold shadow-sm'
                    : 'text-emerald-100/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{t(item.label)}</span>
              </Link>
            );
          })}
          <div className="pt-4 mt-4 border-t border-white/10">
            <Link
              href="/dashboard"
              className="flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-emerald-200/80 hover:bg-white/10"
            >
              <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
              <span>{t('Dashboard')}</span>
            </Link>
          </div>
        </nav>
        <div className="p-4 border-t border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <AvatarChip name={`${me?.user?.firstName} ${me?.user?.lastName}`} size="sm" />
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">{me?.user?.firstName} {me?.user?.lastName}</div>
              <div className="text-[11px] text-emerald-300/70">{t('Super Admin')}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              await apiFetch('/auth/logout', { method: 'POST' }).catch(() => undefined);
              router.replace('/login');
            }}
            className="text-emerald-300/70 hover:text-white"
            aria-label={t('Logout')}
          >
            <LogOut className="h-4 w-4 rtl:rotate-180" />
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[var(--border-color)] bg-[var(--bg-card)] px-6">
          <div className="flex items-center gap-2 text-sm">
            <span className="text-[var(--text-muted)]">{t('Super Admin')}</span>
            <span className="text-[var(--text-muted)]">/</span>
            <span className="font-semibold text-[var(--text-primary)]">
              {pathname.includes('organizations') ? t('Organizations') : pathname.includes('plans') ? t('Plans & Subscriptions') : t('Platform Overview')}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </header>
        <main className="flex-1 p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
