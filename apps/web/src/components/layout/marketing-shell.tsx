'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, Menu, X } from 'lucide-react';
import { ZentrixLogo, LanguageToggle, ThemeToggle } from '@/components/ui/primitives';
import { useI18n } from '@/lib/i18n';

export function MarketingShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { t } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);

  const links = [
    { href: '/', label: 'Product' },
    { href: '/features', label: 'Features' },
    { href: '/pricing', label: 'Pricing' },
    { href: '/contact', label: 'Contact' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-main)]">
      <header className="sticky top-0 z-40 border-b border-[var(--border-color)]/80 bg-[var(--bg-card)]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="shrink-0">
            <ZentrixLogo size="sm" />
          </Link>
          <nav className="hidden md:flex items-center gap-7">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className={`text-sm font-medium transition ${
                  pathname === l.href
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t(l.label)}
              </Link>
            ))}
          </nav>
          <div className="hidden md:flex items-center gap-2.5">
            <LanguageToggle />
            <ThemeToggle />
            <Link href="/login" className="px-3 py-2 text-sm font-medium text-[var(--text-primary)] hover:text-emerald-600 transition">
              {t('Login')}
            </Link>
            <Link href="/register" className="zx-btn-primary">
              <span>{t('Get Started')}</span>
              <ArrowRight className="h-4 w-4 rtl:rotate-180" />
            </Link>
          </div>
          <div className="flex md:hidden items-center gap-2">
            <LanguageToggle compact />
            <button
              type="button"
              onClick={() => setMobileOpen(!mobileOpen)}
              className="rounded-lg border border-[var(--border-color)] p-2 text-[var(--text-primary)]"
              aria-label="Toggle menu"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {mobileOpen && (
          <div className="md:hidden border-t border-[var(--border-color)] bg-[var(--bg-card)] px-4 py-4 space-y-2">
            {links.map((l) => (
              <Link key={l.href} href={l.href} onClick={() => setMobileOpen(false)} className="block rounded-lg px-3 py-2 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]">
                {t(l.label)}
              </Link>
            ))}
            <div className="pt-2 flex gap-2">
              <Link href="/login" className="zx-btn-outline flex-1">{t('Login')}</Link>
              <Link href="/register" className="zx-btn-primary flex-1">{t('Get Started')}</Link>
            </div>
          </div>
        )}
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-[var(--border-color)] bg-[var(--bg-card)]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-8">
            <div className="col-span-2">
              <ZentrixLogo size="sm" />
              <p className="mt-3 max-w-xs text-sm text-[var(--text-secondary)]">
                {t('Enterprise CRM made simple.')}
              </p>
            </div>
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">{t('Product')}</h4>
              <ul className="mt-3 space-y-2 text-sm text-[var(--text-secondary)]">
                <li><Link href="/features" className="hover:text-emerald-600">{t('Features')}</Link></li>
                <li><Link href="/pricing" className="hover:text-emerald-600">{t('Pricing')}</Link></li>
                <li><Link href="/dashboard" className="hover:text-emerald-600">{t('Dashboard')}</Link></li>
              </ul>
            </div>
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">{t('Solutions')}</h4>
              <ul className="mt-3 space-y-2 text-sm text-[var(--text-secondary)]">
                <li><Link href="/contact" className="hover:text-emerald-600">{t('Book a Demo')}</Link></li>
                <li><Link href="/register" className="hover:text-emerald-600">{t('Start Free Trial')}</Link></li>
                <li><Link href="/login" className="hover:text-emerald-600">{t('Login')}</Link></li>
              </ul>
            </div>
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">{t('Resources')}</h4>
              <ul className="mt-3 space-y-2 text-sm text-[var(--text-secondary)]">
                <li><Link href="/api/docs" className="hover:text-emerald-600">API Docs</Link></li>
                <li><Link href="/contact" className="hover:text-emerald-600">{t('Contact')}</Link></li>
              </ul>
            </div>
          </div>
          <div className="mt-10 pt-6 border-t border-[var(--divider-color)] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
            <span>© 2026 ZENTRIX CRM. {t('All rights reserved.')}</span>
            <span>Emerald Intelligence • English & العربية (RTL)</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
