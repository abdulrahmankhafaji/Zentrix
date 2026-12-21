'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Star, ShieldCheck } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, Modal, LoadingState } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { useCan } from '@/lib/permissions';
import { RequirePerm } from '@/components/RequirePerm';

function PaymentMethodsPageInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ brand: 'Visa', last4: '4242', expiryMonth: 12, expiryYear: 2029, cardholderName: 'Alex Morgan' });
  const can = useCan();

  const { data: methods = [], isLoading } = useQuery({ queryKey: ['payment-methods'], queryFn: () => apiFetch<any[]>('/billing/payment-methods') });

  const add = useMutation({
    mutationFn: () => apiFetch('/billing/payment-methods/setup', { method: 'POST', body: JSON.stringify(form) }),
    onSuccess: () => { toast.success('Tokenized card added'); setOpen(false); qc.invalidateQueries({ queryKey: ['payment-methods'] }); },
  });
  const setDef = useMutation({
    mutationFn: (id: string) => apiFetch(`/billing/payment-methods/${id}/default`, { method: 'POST' }),
    onSuccess: () => { toast.success('Default card updated'); qc.invalidateQueries({ queryKey: ['payment-methods'] }); },
  });
  const del = useMutation({
    mutationFn: (id: string) => apiFetch(`/billing/payment-methods/${id}`, { method: 'DELETE' }),
    onSuccess: () => { toast.success('Card removed'); qc.invalidateQueries({ queryKey: ['payment-methods'] }); },
  });

  const primary = methods.find((m: any) => m.isDefault) || methods[0];

  return (
    <DashboardShell>
      <PageHeader title={t('Payment Methods')} subtitle="Tokenized billing metadata only — full card numbers and CVVs are never stored." actions={can('billing.manage') ? <button onClick={() => setOpen(true)} className="zx-btn-primary"><Plus className="h-4 w-4" /> Add Card</button> : undefined} />
      {isLoading ? <LoadingState /> : (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5">
            <div className="rounded-2xl p-6 text-white shadow-soft h-52 flex flex-col justify-between" style={{ backgroundImage: 'url(/images/backgrounds/card-emerald.svg)', backgroundSize: 'cover' }}>
              <div className="flex justify-between items-center">
                <span className="text-xs uppercase tracking-widest opacity-80">ZENTRIX BILLING</span>
                <span className="text-sm font-bold">{primary?.brand || 'Visa'}</span>
              </div>
              <div className="text-xl font-mono tracking-widest">•••• •••• •••• {primary?.last4 || '4242'}</div>
              <div className="flex justify-between text-xs opacity-90">
                <span>{primary?.cardholderName || 'Workspace Owner'}</span>
                <span>{String(primary?.expiryMonth || 12).padStart(2, '0')}/{String(primary?.expiryYear || 2029).slice(-2)}</span>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <ShieldCheck className="h-4 w-4 text-emerald-600" /> Sandbox billing mode — PCI-safe tokenization pattern.
            </div>
          </div>

          <div className="lg:col-span-7 zx-card divide-y divide-[var(--divider-color)] h-fit">
            {methods.map((m: any) => (
              <div key={m.id} className="p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold flex items-center gap-2">
                    {m.brand} •••• {m.last4}
                    {m.isDefault && <span className="rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10px] font-bold">DEFAULT</span>}
                  </div>
                  <div className="text-xs text-[var(--text-muted)]">{m.cardholderName} · Exp {String(m.expiryMonth).padStart(2, '0')}/{m.expiryYear}</div>
                </div>
                <div className="flex items-center gap-2">
                  {!m.isDefault && can('billing.manage') && <button onClick={() => setDef.mutate(m.id)} className="zx-btn-outline text-xs py-1 px-2.5"><Star className="h-3.5 w-3.5" /> Set Default</button>}
                  {can('billing.manage') && <button onClick={() => del.mutate(m.id)} className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"><Trash2 className="h-4 w-4" /></button>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Add Tokenized Payment Method">
        <form onSubmit={(e) => { e.preventDefault(); add.mutate(); }} className="space-y-3">
          <p className="text-[11px] text-[var(--text-muted)]">Demo only: enter last 4 digits instead of a real card number.</p>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="text-xs font-medium">Brand</label><select className="zx-input mt-1" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })}><option>Visa</option><option>Mastercard</option><option>Amex</option></select></div>
            <div><label className="text-xs font-medium">Last 4 Digits</label><input maxLength={4} minLength={4} required className="zx-input mt-1" value={form.last4} onChange={(e) => setForm({ ...form, last4: e.target.value.replace(/\D/g, '') })} /></div>
            <div><label className="text-xs font-medium">Exp Month</label><input type="number" min={1} max={12} required className="zx-input mt-1" value={form.expiryMonth} onChange={(e) => setForm({ ...form, expiryMonth: Number(e.target.value) })} /></div>
            <div><label className="text-xs font-medium">Exp Year</label><input type="number" min={2026} max={2040} required className="zx-input mt-1" value={form.expiryYear} onChange={(e) => setForm({ ...form, expiryYear: Number(e.target.value) })} /></div>
          </div>
          <div><label className="text-xs font-medium">Cardholder Name</label><input required className="zx-input mt-1" value={form.cardholderName} onChange={(e) => setForm({ ...form, cardholderName: e.target.value })} /></div>
          <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setOpen(false)} className="zx-btn-outline">{t('Cancel')}</button><button type="submit" className="zx-btn-primary">{t('Save')}</button></div>
        </form>
      </Modal>
    </DashboardShell>
  );
}

export default function PaymentMethodsPage() {
  return (
    <RequirePerm perm="billing.view">
      <PaymentMethodsPageInner />
    </RequirePerm>
  );
}
