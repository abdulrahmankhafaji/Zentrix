'use client';

import React from 'react';
import { useTheme } from 'next-themes';
import { Sun, Moon, Globe, X, Loader2, AlertCircle, Inbox } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { initials } from '@/lib/api';

export function ZentrixLogo({
  variant = 'auto',
  layout = 'horizontal',
  size = 'md',
}: {
  variant?: 'auto' | 'light' | 'dark';
  layout?: 'horizontal' | 'stacked';
  size?: 'sm' | 'md' | 'lg';
}) {
  const symClass = size === 'sm' ? 'h-7 w-auto' : size === 'lg' ? 'h-12 w-auto' : 'h-9 w-auto';

  if (layout === 'stacked') {
    const h = size === 'lg' ? 'h-28' : size === 'sm' ? 'h-16' : 'h-20';
    if (variant === 'light') {
      return <img src="/images/brand/zentrix-logo-full-light.png" alt="ZENTRIX CRM" className={`${h} w-auto object-contain`} />;
    }
    if (variant === 'dark') {
      return <img src="/images/brand/zentrix-logo-full-dark.png" alt="ZENTRIX CRM" className={`${h} w-auto object-contain`} />;
    }
    return (
      <>
        <img src="/images/brand/zentrix-logo-full-dark.png" alt="ZENTRIX CRM" className={`${h} w-auto object-contain dark:hidden`} />
        <img src="/images/brand/zentrix-logo-full-light.png" alt="ZENTRIX CRM" className={`${h} w-auto object-contain hidden dark:block`} />
      </>
    );
  }

  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      {variant === 'light' ? (
        <img src="/images/brand/zentrix-symbol-light.png" alt="ZENTRIX" className={`${symClass} object-contain`} />
      ) : variant === 'dark' ? (
        <img src="/images/brand/zentrix-symbol-dark.png" alt="ZENTRIX" className={`${symClass} object-contain`} />
      ) : (
        <>
          <img src="/images/brand/zentrix-symbol-dark.png" alt="ZENTRIX" className={`${symClass} object-contain dark:hidden`} />
          <img src="/images/brand/zentrix-symbol-light.png" alt="ZENTRIX" className={`${symClass} object-contain hidden dark:block`} />
        </>
      )}
      <span className="flex flex-col leading-none">
        <span
          className={`font-bold tracking-[0.2em] ${size === 'lg' ? 'text-xl' : size === 'sm' ? 'text-sm' : 'text-[15px]'} ${
            variant === 'light' ? 'text-white' : variant === 'dark' ? 'text-[#062E24]' : 'text-[#062E24] dark:text-white'
          }`}
        >
          ZENTRIX
        </span>
        <span
          className={`mt-1 flex items-center gap-1.5 text-[9px] font-medium tracking-[0.28em] ${
            variant === 'light' ? 'text-emerald-200/80' : 'text-slate-500 dark:text-emerald-200/70'
          }`}
        >
          <span className={`h-px w-3 ${variant === 'light' ? 'bg-emerald-300/60' : 'bg-slate-400/70'}`} />
          CRM
          <span className={`h-px w-3 ${variant === 'light' ? 'bg-emerald-300/60' : 'bg-slate-400/70'}`} />
        </span>
      </span>
    </span>
  );
}

export function LanguageToggle({ compact = false, light = false }: { compact?: boolean; light?: boolean }) {
  const { lang, toggleLang } = useI18n();
  return (
    <button
      type="button"
      onClick={toggleLang}
      aria-label={lang === 'en' ? 'Switch to Arabic' : 'Switch to English'}
      title={lang === 'en' ? 'تبديل اللغة إلى العربية' : 'Switch interface to English'}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
        light
          ? 'border-emerald-400/30 bg-white/10 text-white hover:bg-white/20'
          : 'border-[var(--border-color)] bg-[var(--bg-card)] text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]'
      }`}
    >
      <Globe className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
      <span>{lang === 'en' ? (compact ? 'عربي' : 'العربية') : 'EN'}</span>
    </button>
  );
}

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
      aria-label="Toggle theme"
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)] transition"
    >
      <Sun className="h-4 w-4 hidden dark:block" />
      <Moon className="h-4 w-4 block dark:hidden" />
    </button>
  );
}

const BADGE_MAP: Record<string, string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  PAID: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  WON: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  ACCEPTED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  QUALIFIED: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800',
  CONVERTED: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/50 dark:text-emerald-200',
  SUCCEEDED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300',
  NEW: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800',
  CONTACTED: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800',
  IN_PROGRESS: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300',
  CUSTOMER: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300',
  PARTNER: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300',
  PROPOSAL: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  TRIAL: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300',
  TRIALING: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300',
  OUTSTANDING: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300',
  OPPORTUNITY: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300',
  MEDIUM: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300',
  HIGH: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
  NEGOTIATION: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300',
  OVERDUE: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800',
  LOST: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300',
  SUSPENDED: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300',
  EXPIRED: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300',
  REVOKED: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300',
  LOW: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  NOT_STARTED: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300',
  LEAD: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300',
};

export function StatusBadge({ value, status, label }: { value?: string | null; status?: string | null; label?: string | null }) {
  const { t } = useI18n();
  const raw = status ?? value ?? 'UNKNOWN';
  const key = raw.toUpperCase().replace(/\s+/g, '_');
  const cls = BADGE_MAP[key] || 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300';
  const pretty = label || (raw || '—').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${cls}`}>
      {t(pretty)}
    </span>
  );
}

const AVATAR_TONES = [
  'bg-emerald-600 text-white',
  'bg-teal-600 text-white',
  'bg-sky-600 text-white',
  'bg-indigo-600 text-white',
  'bg-amber-600 text-white',
  'bg-rose-600 text-white',
];

export function AvatarChip({ name, size = 'sm' }: { name?: string | null; size?: 'xs' | 'sm' | 'md' | 'lg' }) {
  const str = name || 'User';
  const idx = str.split('').reduce((s, c) => s + c.charCodeAt(0), 0) % AVATAR_TONES.length;
  const dim = size === 'xs' ? 'h-6 w-6 text-[10px]' : size === 'lg' ? 'h-14 w-14 text-lg' : size === 'md' ? 'h-9 w-9 text-xs' : 'h-7 w-7 text-[11px]';
  return (
    <span className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${dim} ${AVATAR_TONES[idx]}`}>
      {initials(str)}
    </span>
  );
}

export function KpiCard({
  label,
  value,
  sub,
  delta,
  trend,
  icon,
  tone = 'emerald',
}: {
  label: string;
  value: string | number;
  sub?: string;
  delta?: string;
  trend?: string;
  icon?: React.ReactNode | React.ElementType;
  tone?: 'emerald' | 'blue' | 'amber' | 'rose' | 'purple';
}) {
  const { t } = useI18n();
  const effectiveDelta = delta ?? trend;
  const iconTone = {
    emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400',
    blue: 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400',
    amber: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400',
    rose: 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400',
    purple: 'bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-400',
  }[tone];
  const renderIcon = () => {
    if (!icon) return null;
    if (React.isValidElement(icon)) return icon;
    const IconComp = icon as React.ElementType;
    return <IconComp className="h-4 w-4" />;
  };
  return (
    <div className="zx-card p-5 flex flex-col justify-between gap-3">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-[var(--text-secondary)]">{t(label)}</span>
        {icon && <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${iconTone}`}>{renderIcon()}</span>}
      </div>
      <div className="flex items-baseline gap-2.5 flex-wrap">
        <span className="text-2xl font-bold tracking-tight tabular-nums text-[var(--text-primary)]">{value}</span>
        {effectiveDelta && (
          <span
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              effectiveDelta.startsWith('-')
                ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300'
                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
            }`}
          >
            {effectiveDelta}
          </span>
        )}
      </div>
      {sub && <span className="text-xs text-[var(--text-muted)]">{t(sub)}</span>}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">{t(title)}</h1>
        {subtitle && <p className="mt-1 text-sm text-[var(--text-secondary)]">{t(subtitle)}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  const { t } = useI18n();
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4" onClick={onClose}>
      <div
        className={`w-full ${maxWidth} max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] shadow-2xl`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--divider-color)] px-5 py-4">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">{t(title)}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function LoadingState() {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-center justify-center py-20 gap-3 text-[var(--text-secondary)]">
      <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
      <span className="text-sm">{t('Loading...')}</span>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="zx-card p-8 flex flex-col items-center text-center gap-3">
      <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-rose-50 text-rose-600 dark:bg-rose-950/50">
        <AlertCircle className="h-5 w-5" />
      </span>
      <p className="text-sm font-medium text-[var(--text-primary)]">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="zx-btn-outline">
          {t('Refresh')}
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="zx-card p-10 flex flex-col items-center text-center gap-3">
      <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50">
        <Inbox className="h-6 w-6" />
      </span>
      <h3 className="text-base font-semibold text-[var(--text-primary)]">{t(title)}</h3>
      {description && <p className="max-w-md text-sm text-[var(--text-secondary)]">{description}</p>}
      {action}
    </div>
  );
}
