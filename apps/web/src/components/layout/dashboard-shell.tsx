'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard, Users, UserPlus, Contact, Building2, Database,
  GitBranch, CheckSquare, Calendar, Activity, BarChart3, TrendingUp,
  Sparkles, UsersRound, ShieldCheck, MailPlus, CreditCard, Receipt,
  Wallet, Settings, Layers, UserCog, Bell, Search, HelpCircle,
  LogOut, Menu, X, ChevronDown, Shield,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { ZentrixLogo, LanguageToggle, ThemeToggle, AvatarChip } from '@/components/ui/primitives';
import { toast } from 'sonner';

interface NavGroup {
  label: string;
  items: { href: string; label: string; icon: any; matchPrefix?: string; perm?: string }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'CRM',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard , perm: 'dashboard.view' },
      { href: '/leads', label: 'Leads', icon: UserPlus, matchPrefix: '/leads' , perm: 'leads.view' },
      { href: '/contacts', label: 'Contacts', icon: Contact , perm: 'contacts.view' },
      { href: '/companies', label: 'Companies', icon: Building2 , perm: 'companies.view' },
      { href: '/data-management', label: 'Data Management', icon: Database , perm: 'data.import' },
    ],
  },
  {
    label: 'Sales',
    items: [
      { href: '/pipeline', label: 'Sales Pipeline', icon: GitBranch, matchPrefix: '/deals' , perm: 'deals.view' },
      { href: '/tasks', label: 'Tasks', icon: CheckSquare , perm: 'tasks.view' },
      { href: '/calendar', label: 'Calendar', icon: Calendar , perm: 'calendar.view' },
      { href: '/activities', label: 'Activities', icon: Activity , perm: 'activities.view' },
    ],
  },
  {
    label: 'Analytics',
    items: [
      { href: '/analytics/reports', label: 'Sales Reports', icon: BarChart3 , perm: 'analytics.view' },
      { href: '/analytics/performance', label: 'Performance', icon: TrendingUp , perm: 'analytics.view' },
      { href: '/ai-assistant', label: 'AI Assistant', icon: Sparkles , perm: 'ai.use' },
    ],
  },
  {
    label: 'Team',
    items: [
      { href: '/team/members', label: 'Members', icon: Users , perm: 'team.view' },
      { href: '/team/teams', label: 'Teams', icon: UsersRound , perm: 'team.view' },
      { href: '/team/roles', label: 'Roles & Permissions', icon: ShieldCheck , perm: 'roles.view' },
      { href: '/team/invitations', label: 'Invitations', icon: MailPlus , perm: 'invitations.view' },
    ],
  },
  {
    label: 'Billing',
    items: [
      { href: '/billing/plans', label: 'Subscription Plans', icon: CreditCard , perm: 'billing.view' },
      { href: '/billing/subscription', label: 'Current Subscription', icon: Layers , perm: 'billing.view' },
      { href: '/billing/invoices', label: 'Invoices', icon: Receipt , perm: 'billing.view' },
      { href: '/billing/payment-methods', label: 'Payment Methods', icon: Wallet , perm: 'billing.view' },
    ],
  },
  {
    label: 'Settings',
    items: [
      { href: '/settings/organization', label: 'Organization Settings', icon: Settings , perm: 'organization.settings.view' },
      { href: '/settings/workspace', label: 'Workspace Settings', icon: Layers , perm: 'workspace.view' },
      { href: '/settings/profile', label: 'Profile', icon: UserCog },
      { href: '/notifications', label: 'Notifications', icon: Bell , perm: 'notifications.view' },
    ],
  },
];

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t, isAr } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);

  const { data: me, isError, isLoading, refetch } = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => apiFetch('/auth/me'),
    retry: false,
  });

  useEffect(() => {
    if (isError) {
      router.replace(`/login?next=${encodeURIComponent(pathname || '/dashboard')}`);
    }
  }, [isError, pathname, router]);

  // Nav entries carry the permission their page requires; a role only sees what
  // it can open. The API still enforces every permission.
  const can = (perm: string) => ((me?.permissions as string[]) || []).includes(perm);

  const { data: searchRes } = useQuery({
    queryKey: ['global-search', searchTerm],
    queryFn: () => apiFetch(`/search?q=${encodeURIComponent(searchTerm)}`),
    enabled: searchTerm.trim().length >= 2,
  });

  const handleLogout = async () => {
    await apiFetch('/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.replace('/login');
  };

  const handleSwitchWs = async (workspaceId: string) => {
    try {
      await apiFetch('/auth/switch-workspace', { method: 'POST', body: JSON.stringify({ workspaceId }) });
      setWsOpen(false);
      toast.success(t('Workspace updated'));
      refetch();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const handleSwitchOrg = async (organizationId: string) => {
    try {
      await apiFetch('/auth/switch-organization', { method: 'POST', body: JSON.stringify({ organizationId }) });
      setWsOpen(false);
      window.location.reload();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const activeWs = me?.workspaces?.find((w: any) => w.id === me.activeWorkspaceId) || me?.workspaces?.[0];
  const activeOrg = me?.organizations?.find((o: any) => o.id === me.activeOrganizationId) || me?.organizations?.[0];
  const crumb = pathname.split('/').filter(Boolean).map((p) => p.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())).join(' / ');

  if (isLoading || isError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-main)]">
        <div className="flex flex-col items-center gap-3">
          <ZentrixLogo size="md" />
          <p className="text-sm text-[var(--text-secondary)]">{t('Loading...')}</p>
        </div>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[var(--bg-sidebar)] border-e border-[var(--border-color)]">
      <div className="flex h-16 items-center justify-between px-4 border-b border-[var(--divider-color)] shrink-0">
        <Link href="/dashboard">
          <ZentrixLogo size="sm" />
        </Link>
        <button type="button" onClick={() => setMobileOpen(false)} className="lg:hidden p-1 text-[var(--text-secondary)]">
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Org / Workspace Switcher */}
      <div className="px-3 pt-3 pb-2 relative">
        <button
          type="button"
          onClick={() => setWsOpen(!wsOpen)}
          className="w-full flex items-center justify-between gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-main)] px-3 py-2 text-start text-xs font-medium text-[var(--text-primary)] hover:border-emerald-500/50 transition"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Building2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="truncate">{activeWs?.name || activeOrg?.name || t('Global Workspace')}</span>
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
        </button>
        {wsOpen && (
          <div className="absolute start-3 end-3 top-full z-30 mt-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] shadow-xl p-2 space-y-1">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase text-[var(--text-muted)]">{t('Organizations')}</div>
            {(me?.organizations || []).map((o: any) => (
              <button
                key={o.id}
                type="button"
                onClick={() => handleSwitchOrg(o.id)}
                className={`w-full rounded-lg px-2 py-1.5 text-start text-xs flex justify-between ${
                  o.id === me?.activeOrganizationId ? 'bg-emerald-50 text-emerald-700 font-semibold dark:bg-emerald-950/50 dark:text-emerald-300' : 'hover:bg-[var(--bg-secondary)]'
                }`}
              >
                <span className="truncate">{o.name}</span>
                <span className="text-[10px] opacity-70">{o.roleName}</span>
              </button>
            ))}
            {(me?.workspaces || []).length > 0 && (
              <>
                <div className="px-2 pt-2 pb-1 text-[10px] font-semibold uppercase text-[var(--text-muted)] border-t border-[var(--divider-color)]">{t('Workspace')}</div>
                {(me?.workspaces || []).map((w: any) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => handleSwitchWs(w.id)}
                    className={`w-full rounded-lg px-2 py-1.5 text-start text-xs ${
                      w.id === me?.activeWorkspaceId ? 'bg-emerald-50 text-emerald-700 font-semibold dark:bg-emerald-950/50 dark:text-emerald-300' : 'hover:bg-[var(--bg-secondary)]'
                    }`}
                  >
                    {w.name}
                  </button>
                ))}
              </>
            )}
          </div>
        )}
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-4">
        {NAV_GROUPS.map((g) => ({
          ...g,
          // A role only sees the sections it can actually open.
          items: g.items.filter((item) => !item.perm || can(item.perm)),
        })).filter((g) => g.items.length > 0).map((g) => (
          <div key={g.label}>
            <div className="px-2.5 mb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t(g.label)}
            </div>
            <div className="space-y-0.5">
              {g.items.map((item) => {
                const Icon = item.icon;
                const active =
                  pathname === item.href ||
                  (item.matchPrefix && pathname.startsWith(item.matchPrefix));
                const isAi = item.href === '/ai-assistant';
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition ${
                      active && isAi
                        ? 'bg-gradient-to-r from-[#064E3B] to-[#059669] text-white shadow-sm'
                        : active
                        ? 'bg-[#059669] text-white shadow-sm dark:bg-[#10B981] dark:text-[#04241b]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${!active && isAi ? 'text-emerald-600 dark:text-emerald-400' : ''}`} />
                    <span className="truncate">{t(item.label)}</span>
                    {item.href === '/notifications' && (me?.unreadNotifications || 0) > 0 && (
                      <span className="ms-auto rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {me.unreadNotifications}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}

        {me?.isPlatformAdmin && (
          <div>
            <div className="px-2.5 mb-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              {t('Super Admin')}
            </div>
            <Link
              href="/super-admin/dashboard"
              className="flex items-center gap-2.5 rounded-lg bg-[#052E24] px-2.5 py-2 text-[13px] font-medium text-emerald-200 hover:bg-[#064E3B] transition"
            >
              <Shield className="h-4 w-4 shrink-0" />
              <span>{t('Platform Overview')}</span>
            </Link>
          </div>
        )}
      </nav>

      {/* Dark Emerald Upgrade Card (matches Dashboard mockup!) */}
      <div className="p-3 shrink-0 space-y-3">
        <div
          className="rounded-xl p-3.5 text-white relative overflow-hidden"
          style={{ background: 'linear-gradient(135deg, #052E24 0%, #064E3B 55%, #059669 100%)' }}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-xs font-semibold">{t('Upgrade to Pro')}</span>
            <span className="rounded-full bg-emerald-400/25 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
              {t('Get 20% off')}
            </span>
          </div>
          <p className="text-[11px] text-emerald-100/80 mb-2.5">
            {t('Upgrade to unlock AI insights & unlimited pipelines.')}
          </p>
          <Link
            href="/billing/plans"
            className="block w-full rounded-lg bg-emerald-400 py-1.5 text-center text-xs font-semibold text-[#052E24] hover:bg-emerald-300 transition"
          >
            {t('Upgrade Plan')}
          </Link>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--divider-color)] pt-3">
          <Link href="/settings/profile" className="flex items-center gap-2.5 min-w-0 flex-1">
            <AvatarChip name={`${me?.user?.firstName || ''} ${me?.user?.lastName || ''}`} size="sm" />
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                {me?.user?.firstName} {me?.user?.lastName}
              </div>
              <div className="truncate text-[11px] text-[var(--text-muted)]">{me?.role?.name || 'Member'}</div>
            </div>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            aria-label={t('Logout')}
            title={t('Logout')}
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-rose-600 transition"
          >
            <LogOut className="h-4 w-4 rtl:rotate-180" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[var(--bg-main)]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileOpen(false)} />
          <aside className={`relative z-10 w-64 h-full ${isAr ? 'ms-auto' : ''}`}>{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[var(--border-color)] bg-[var(--bg-card)]/95 backdrop-blur px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-lg border border-[var(--border-color)] p-2 text-[var(--text-primary)]"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="hidden sm:flex items-center gap-1.5 text-xs text-[var(--text-muted)] truncate">
              <span>{t('Pages')}</span>
              <span>/</span>
              <span className="font-medium text-[var(--text-primary)] truncate">{crumb}</span>
            </div>
          </div>

          {/* Global Search */}
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchTerm}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => setTimeout(() => setSearchOpen(false), 180)}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('Search anything...')}
              className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-main)] ps-9 pe-3 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-emerald-500 focus:outline-none"
            />
            {searchOpen && searchTerm.trim().length >= 2 && searchRes && (
              <div className="absolute start-0 end-0 top-full mt-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] shadow-2xl p-2 z-50 max-h-80 overflow-y-auto">
                {(['leads', 'contacts', 'companies', 'deals', 'tasks'] as const).map((grp) =>
                  searchRes[grp]?.length ? (
                    <div key={grp} className="mb-2">
                      <div className="px-2 py-1 text-[10px] font-semibold uppercase text-[var(--text-muted)]">{t(grp)}</div>
                      {searchRes[grp].map((r: any) => (
                        <Link
                          key={r.id}
                          href={grp === 'leads' ? `/leads/${r.id}` : grp === 'deals' ? `/deals/${r.id}` : `/${grp}`}
                          className="block rounded-lg px-2 py-1.5 text-xs hover:bg-[var(--bg-secondary)]"
                        >
                          {r.name || r.title || `${r.firstName} ${r.lastName}`}
                        </Link>
                      ))}
                    </div>
                  ) : null,
                )}
                {!['leads', 'contacts', 'companies', 'deals', 'tasks'].some((k) => searchRes[k]?.length) && (
                  <p className="px-2 py-3 text-center text-xs text-[var(--text-muted)]">{t('No results found')}</p>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <LanguageToggle />
            <Link
              href="/notifications"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
              aria-label={t('Notifications')}
            >
              <Bell className="h-4 w-4" />
              {(me?.unreadNotifications || 0) > 0 && (
                <span className="absolute -top-1 -end-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                  {me.unreadNotifications}
                </span>
              )}
            </Link>
            <Link
              href="/api/docs"
              className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
              title="API Swagger Docs"
              aria-label="Help"
            >
              <HelpCircle className="h-4 w-4" />
            </Link>
            <ThemeToggle />
            <Link href="/settings/profile" className="hidden sm:inline-flex">
              <AvatarChip name={`${me?.user?.firstName || ''} ${me?.user?.lastName || ''}`} size="sm" />
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
