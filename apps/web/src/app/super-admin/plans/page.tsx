'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Edit2, Check } from 'lucide-react';
import { SuperAdminShell } from '@/components/layout/super-admin-shell';
import { PageHeader, Modal, LoadingState } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { toast } from 'sonner';

export default function SuperAdminPlansPage() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<any>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['sa-plans'],
    queryFn: () => apiFetch<any>('/super-admin/plans'),
  });
  const plans: any[] = data?.plans || [];

  const save = useMutation({
    mutationFn: () => apiFetch(`/super-admin/plans/${editing.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: editing.name,
        monthlyPrice: Number(editing.monthlyPrice),
        annualPrice: Number(editing.annualPrice),
        maxMembers: Number(editing.maxMembers),
        maxLeads: Number(editing.maxLeads),
      }),
    }),
    onSuccess: () => { toast.success('Plan updated globally'); setEditing(null); qc.invalidateQueries({ queryKey: ['sa-plans'] }); },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <SuperAdminShell>
      <PageHeader title="Global Plans Management" subtitle="Configure SaaS subscription tiers, pricing, and resource quotas." />
      {isLoading ? <LoadingState /> : (
        <div className="grid md:grid-cols-3 gap-5">
          {plans.map((p: any) => {
            const feats: string[] = p.features || (() => { try { return JSON.parse(p.featuresJson || '[]'); } catch { return []; } })();
            return (
              <div key={p.id} className={`zx-card p-6 flex flex-col justify-between ${p.isPopular ? 'border-2 border-[#059669]' : ''}`}>
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold">{p.name}</h3>
                    <button type="button" onClick={() => setEditing({ ...p })} className="p-1.5 rounded-lg hover:bg-[var(--bg-secondary)] text-[var(--text-secondary)]">
                      <Edit2 className="h-4 w-4" />
                    </button>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-1">{p.description}</p>
                  <div className="my-4 text-3xl font-extrabold tabular-nums">
                    {p.isCustom ? 'Custom' : `$${p.monthlyPrice}`}
                    {!p.isCustom && <span className="text-xs font-normal text-[var(--text-muted)]"> / mo (${p.annualPrice} annual)</span>}
                  </div>
                  <div className="text-xs space-y-1 text-[var(--text-secondary)] mb-4 pb-4 border-b border-[var(--divider-color)]">
                    <div>Max Members: <strong>{p.maxMembers >= 999999 ? 'Unlimited' : p.maxMembers}</strong></div>
                    <div>Max Leads: <strong>{p.maxLeads >= 999999 ? 'Unlimited' : Number(p.maxLeads).toLocaleString()}</strong></div>
                    <div>Active Subscribers: <strong>{p._count?.subscriptions ?? 0}</strong></div>
                  </div>
                  <ul className="space-y-1.5 text-xs text-[var(--text-secondary)]">
                    {feats.map((f: string) => <li key={f} className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-emerald-600" />{f}</li>)}
                  </ul>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title={`Edit Plan: ${editing?.name || ''}`}>
        {editing && (
          <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-3">
            <div><label className="text-xs font-medium">Plan Name</label><input className="zx-input mt-1" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="text-xs font-medium">Monthly ($)</label><input type="number" className="zx-input mt-1" value={editing.monthlyPrice} onChange={(e) => setEditing({ ...editing, monthlyPrice: e.target.value })} /></div>
              <div><label className="text-xs font-medium">Annual ($)</label><input type="number" className="zx-input mt-1" value={editing.annualPrice} onChange={(e) => setEditing({ ...editing, annualPrice: e.target.value })} /></div>
              <div><label className="text-xs font-medium">Max Members</label><input type="number" className="zx-input mt-1" value={editing.maxMembers} onChange={(e) => setEditing({ ...editing, maxMembers: e.target.value })} /></div>
              <div><label className="text-xs font-medium">Max Leads</label><input type="number" className="zx-input mt-1" value={editing.maxLeads} onChange={(e) => setEditing({ ...editing, maxLeads: e.target.value })} /></div>
            </div>
            <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setEditing(null)} className="zx-btn-outline">Cancel</button><button type="submit" className="zx-btn-primary">Save Plan</button></div>
          </form>
        )}
      </Modal>
    </SuperAdminShell>
  );
}
