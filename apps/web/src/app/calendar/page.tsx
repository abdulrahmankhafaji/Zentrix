'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Calendar as CalIcon } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, StatusBadge } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { RequirePerm } from '@/components/RequirePerm';

function CalendarPageInner() {
  const { t } = useI18n();
  const [cursor, setCursor] = useState(new Date());
  const { data } = useQuery({ queryKey: ['tasks', 'all'], queryFn: () => apiFetch<any>('/tasks') });
  const tasks: any[] = data?.data || [];

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [...Array(firstDay).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];

  return (
    <DashboardShell>
      <PageHeader
        title={t('Calendar')}
        subtitle="Monthly schedule of sales calls, meetings, renewals, and due tasks."
        actions={
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setCursor(new Date(year, month - 1, 1))} className="zx-btn-outline p-2"><ChevronLeft className="h-4 w-4 rtl:rotate-180" /></button>
            <span className="text-sm font-semibold min-w-[140px] text-center">{cursor.toLocaleString('en-US', { month: 'long', year: 'numeric' })}</span>
            <button type="button" onClick={() => setCursor(new Date(year, month + 1, 1))} className="zx-btn-outline p-2"><ChevronRight className="h-4 w-4 rtl:rotate-180" /></button>
          </div>
        }
      />

      <div className="zx-card overflow-hidden">
        <div className="grid grid-cols-7 bg-[var(--bg-main)] border-b border-[var(--border-color)] text-center text-[11px] font-semibold uppercase text-[var(--text-muted)]">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="py-2.5">{d}</div>)}
        </div>
        <div className="grid grid-cols-7 divide-x divide-y divide-[var(--divider-color)]">
          {cells.map((day, idx) => {
            const items = day
              ? tasks.filter((tk: any) => {
                  const dt = new Date(tk.dueAt || tk.createdAt);
                  return dt.getFullYear() === year && dt.getMonth() === month && dt.getDate() === day;
                })
              : [];
            return (
              <div key={idx} className={`min-h-[100px] p-2 ${day ? '' : 'bg-[var(--bg-main)]/50'}`}>
                {day && (
                  <>
                    <div className="text-xs font-semibold text-[var(--text-secondary)] mb-1">{day}</div>
                    <div className="space-y-1">
                      {items.slice(0, 3).map((ev: any) => (
                        <div key={ev.id} className="rounded px-1.5 py-0.5 text-[10px] font-medium bg-emerald-50 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200 truncate">
                          {ev.title}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-5 zx-card p-5">
        <h3 className="text-sm font-semibold mb-3 flex items-center gap-2"><CalIcon className="h-4 w-4 text-emerald-600" /> Scheduled Tasks ({tasks.length})</h3>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {tasks.slice(0, 6).map((tk: any) => (
            <div key={tk.id} className="rounded-xl border border-[var(--border-color)] p-3 flex items-center justify-between">
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate">{tk.title}</div>
                <div className="text-[10px] text-[var(--text-muted)]">{tk.dueAt ? new Date(tk.dueAt).toLocaleDateString() : '—'}</div>
              </div>
              <StatusBadge status={tk.priority} />
            </div>
          ))}
        </div>
      </div>
    </DashboardShell>
  );
}

export default function CalendarPage() {
  return (
    <RequirePerm perm="calendar.view">
      <CalendarPageInner />
    </RequirePerm>
  );
}
