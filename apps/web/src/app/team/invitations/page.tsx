'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Link2, Mail, RefreshCw, Trash2 } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, StatusBadge, LoadingState } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { useCan } from '@/lib/permissions';
import { RequirePerm } from '@/components/RequirePerm';

function InvitationsPageInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState('');
  const can = useCan();
  const [inviteLink, setInviteLink] = useState<string>('');

  const { data, isLoading } = useQuery({ queryKey: ['invites'], queryFn: () => apiFetch<any>('/invitations') });
  const { data: roleData } = useQuery({ queryKey: ['team-roles'], queryFn: () => apiFetch<any>('/roles'), enabled: can('roles.view') });

  const invites: any[] = data?.data || [];
  const roles: any[] = roleData?.roles || [];

  const showLink = (res: any) => {
    if (res?.inviteUrl) {
      setInviteLink(res.inviteUrl);
      // No email provider is configured on this deployment, so the link is shown
      // to the inviter to pass on instead of pretending an email was sent.
      toast.success('Invitation created — copy the link below and send it to them.');
    }
  };

  const sendInvite = useMutation({
    mutationFn: () => apiFetch('/invitations', { method: 'POST', body: JSON.stringify({ email, roleId: roleId || roles[0]?.id }) }),
    onSuccess: (res: any) => {
      showLink(res);
      setEmail('');
      qc.invalidateQueries({ queryKey: ['invites'] });
      qc.invalidateQueries({ queryKey: ['team-members'] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const resend = useMutation({
    mutationFn: (id: string) => apiFetch(`/invitations/${id}/resend`, { method: 'POST' }),
    onSuccess: (res: any) => { showLink(res); qc.invalidateQueries({ queryKey: ['invites'] }); },
    onError: (e: any) => toast.error(e.message),
  });

  const revoke = useMutation({
    mutationFn: (id: string) => apiFetch(`/invitations/${id}/revoke`, { method: 'POST' }),
    onSuccess: () => { toast.success('Invitation revoked'); qc.invalidateQueries({ queryKey: ['invites'] }); },
    onError: (e: any) => toast.error(e.message),
  });

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink);
      toast.success('Link copied');
    } catch {
      toast.error('Copy failed — select the link and copy it manually.');
    }
  };

  return (
    <DashboardShell>
      <PageHeader title={t('Invitations')} subtitle="Single-use, time-limited invitation links. Only the token hash is stored." />

      {inviteLink && (
        <div className="zx-card p-4 mb-5 border-emerald-300 bg-emerald-50/60">
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
            <Link2 className="h-4 w-4" /> Invitation link (send this to the invitee)
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="flex-1 min-w-[240px] break-all rounded-lg bg-white/80 px-3 py-2 text-[11px] text-[var(--text-primary)]">{inviteLink}</code>
            <button type="button" onClick={copyLink} className="zx-btn-outline text-xs"><Copy className="h-3.5 w-3.5" /> {t('Copy')}</button>
            <button type="button" onClick={() => setInviteLink('')} className="text-xs text-[var(--text-muted)] underline">dismiss</button>
          </div>
          <p className="mt-2 text-[11px] text-emerald-900/70">
            Email delivery is not configured on this deployment, so the link is shown here instead of being emailed.
          </p>
        </div>
      )}

      <form onSubmit={(e) => { e.preventDefault(); sendInvite.mutate(); }} className="zx-card p-5 mb-5 flex flex-wrap gap-3 items-end">
        <div className="flex-1 min-w-[220px]">
          <label className="text-xs font-medium text-[var(--text-secondary)]">Colleague Email</label>
          <input required type="email" className="zx-input mt-1" placeholder="newrep@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="w-48">
          <label className="text-xs font-medium text-[var(--text-secondary)]">Assign Role</label>
          <select className="zx-input mt-1" value={roleId || roles[0]?.id || ''} onChange={(e) => setRoleId(e.target.value)}>
            {roles.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
        <button type="submit" disabled={sendInvite.isPending || !can('invitations.create')} className="zx-btn-primary"><Mail className="h-4 w-4" /> Create Invite</button>
      </form>

      {isLoading ? <LoadingState /> : (
        <div className="zx-card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-[var(--bg-main)] text-[11px] uppercase text-[var(--text-muted)] border-b border-[var(--border-color)]">
              <tr>
                <th className="px-5 py-3 text-start">{t('Email')}</th>
                <th className="px-5 py-3 text-start">Role</th>
                <th className="px-5 py-3 text-start">{t('Status')}</th>
                <th className="px-5 py-3 text-start">Expires</th>
                <th className="px-5 py-3 text-end">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--divider-color)]">
              {invites.length === 0 ? <tr><td colSpan={5} className="px-5 py-8 text-center text-xs text-[var(--text-muted)]">No invitations sent yet.</td></tr> : invites.map((inv: any) => (
                <tr key={inv.id}>
                  <td className="px-5 py-3 flex items-center gap-2"><Mail className="h-4 w-4 text-emerald-600" /> {inv.email}</td>
                  <td className="px-5 py-3 text-[var(--text-secondary)]">{inv.role?.name || inv.teamName || '—'}</td>
                  <td className="px-5 py-3"><StatusBadge status={inv.status} /></td>
                  <td className="px-5 py-3 text-xs text-[var(--text-muted)]">{inv.expiresAt ? new Date(inv.expiresAt).toLocaleDateString() : '—'}</td>
                  <td className="px-5 py-3 text-end">
                    {inv.status === 'PENDING' && (
                      <div className="flex items-center justify-end gap-1">
                        {can('invitations.resend') && <button type="button" title="Resend" onClick={() => resend.mutate(inv.id)} className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg"><RefreshCw className="h-4 w-4" /></button>}
                        {can('invitations.revoke') && <button type="button" title="Revoke" onClick={() => revoke.mutate(inv.id)} className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"><Trash2 className="h-4 w-4" /></button>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DashboardShell>
  );
}

export default function InvitationsPage() {
  return (
    <RequirePerm perm="invitations.view">
      <InvitationsPageInner />
    </RequirePerm>
  );
}
