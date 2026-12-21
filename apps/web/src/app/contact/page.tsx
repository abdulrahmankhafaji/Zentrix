'use client';

import React, { useState } from 'react';
import { Mail, Phone, MapPin, CheckCircle2, Send } from 'lucide-react';
import { MarketingShell } from '@/components/layout/marketing-shell';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';

export default function ContactPage() {
  const { t } = useI18n();
  const [form, setForm] = useState({
    fullName: '', workEmail: '', companyName: '', jobTitle: '',
    companySize: '51-200 Employees', phone: '', subject: 'Request a Live Product Demo', message: '',
  });
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await apiFetch('/contact-requests', { method: 'POST', body: JSON.stringify(form) });
      setSent(true);
      toast.success(t('Message Sent!'));
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <MarketingShell>
      <section className="py-16 mx-auto max-w-6xl px-4 sm:px-6">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h1 className="text-4xl font-extrabold text-[var(--text-primary)]">{t("Let's Talk About Growing Your Business")}</h1>
          <p className="mt-3 text-[var(--text-secondary)]">{t('Request a personalized live demo, explore enterprise solutions, or ask our team anything.')}</p>
        </div>
        <div className="grid lg:grid-cols-12 gap-8">
          <div className="lg:col-span-4 zx-card p-6 space-y-6 h-fit">
            <div>
              <h2 className="text-lg font-bold text-[var(--text-primary)]">{t('Contact Information')}</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-1">Our team replies within 2 business hours.</p>
            </div>
            {[
              { icon: Mail, l: 'Email', v: 'hello@zentrixcrm.example' },
              { icon: Phone, l: 'Phone', v: '+1 (800) 555-0192' },
              { icon: MapPin, l: 'Address', v: '100 Pine Street, San Francisco, CA' },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.l} className="flex items-start gap-3">
                  <span className="h-9 w-9 rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 flex items-center justify-center shrink-0">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="text-xs font-semibold text-[var(--text-muted)]">{t(item.l)}</div>
                    <div className="text-sm font-medium text-[var(--text-primary)]">{item.v}</div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="lg:col-span-8 zx-card p-6 sm:p-8">
            {sent ? (
              <div className="py-12 text-center space-y-3">
                <CheckCircle2 className="h-14 w-14 text-emerald-600 mx-auto" />
                <h3 className="text-xl font-bold">{t('Message Sent!')}</h3>
                <p className="text-sm text-[var(--text-secondary)]">Your demo request has been saved to the database.</p>
                <button type="button" onClick={() => setSent(false)} className="zx-btn-outline mt-2">{t('Send Message')}</button>
              </div>
            ) : (
              <form onSubmit={submit} className="space-y-4">
                <h2 className="text-lg font-bold text-[var(--text-primary)] mb-2">{t('Schedule a Demo & Send Message')}</h2>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Full Name')} *</label>
                    <input required className="zx-input mt-1" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} placeholder="John Doe" />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Work Email')} *</label>
                    <input required type="email" className="zx-input mt-1" value={form.workEmail} onChange={(e) => setForm({ ...form, workEmail: e.target.value })} placeholder="john@company.com" />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Company Name')} *</label>
                    <input required className="zx-input mt-1" value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} placeholder="Acme Corp" />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Job Title')}</label>
                    <input className="zx-input mt-1" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} placeholder="Head of Sales" />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Company Size')}</label>
                    <select className="zx-input mt-1" value={form.companySize} onChange={(e) => setForm({ ...form, companySize: e.target.value })}>
                      <option>1-10 Employees</option>
                      <option>11-50 Employees</option>
                      <option>51-200 Employees</option>
                      <option>200+ Employees</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Phone')}</label>
                    <input className="zx-input mt-1" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+1 (555) 123-4567" />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Subject')} *</label>
                  <input required className="zx-input mt-1" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
                </div>
                <div>
                  <label className="text-xs font-medium text-[var(--text-secondary)]">{t('Message')} *</label>
                  <textarea required rows={4} className="zx-input mt-1" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} placeholder="Tell us about your team and goals..." />
                </div>
                <button type="submit" disabled={loading} className="zx-btn-primary w-full py-2.5">
                  <Send className="h-4 w-4" />
                  <span>{loading ? t('Loading...') : t('Send Message')}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </section>
    </MarketingShell>
  );
}
