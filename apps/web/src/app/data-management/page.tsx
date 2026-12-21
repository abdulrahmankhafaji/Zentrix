'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Upload, Download, FileSpreadsheet, CheckCircle2 } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { PageHeader, StatusBadge } from '@/components/ui/primitives';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { useCan } from '@/lib/permissions';
import { RequirePerm } from '@/components/RequirePerm';

const SAMPLE_CSV = `firstName,lastName,email,companyName,source,estimatedValue
Nadia,Hassan,nadia@samplecorp.example,Sample Corp,Website,24000
Omar,Farouk,omar@desertcloud.example,Desert Cloud,Referral,38500`;

function DataManagementPageInner() {
  const can = useCan();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [entity, setEntity] = useState<'leads' | 'contacts'>('leads');
  const [csv, setCsv] = useState(SAMPLE_CSV);
  const [result, setResult] = useState<any>(null);
  const [fileName, setFileName] = useState<string>('');

  const { data: jobs = [] } = useQuery({
    queryKey: ['dm-jobs'],
    queryFn: () => apiFetch<any[]>('/data-management/imports'),
  });

  const runImport = useMutation({
    mutationFn: () => apiFetch('/data-management/imports', {
      method: 'POST',
      body: JSON.stringify({ entityType: entity, fileName: fileName || `${entity}-import.csv`, csvContent: csv }),
    }),
    onSuccess: (res: any) => {
      setResult(res);
      toast.success('CSV import processed!');
      qc.invalidateQueries({ queryKey: ['dm-jobs'] });
      qc.invalidateQueries({ queryKey: [entity] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const onFile = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    setFileName(file.name);
    reader.onload = () => setCsv(String(reader.result || ''));
    reader.readAsText(file);
  };

  return (
    <DashboardShell>
      <PageHeader title={t('Import / Export')} subtitle="Safely import CSV records with validation and export formula-neutralized spreadsheets." />

      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 zx-card p-6 space-y-4">
          <div className="flex items-center gap-2"><Upload className="h-5 w-5 text-emerald-600" /><h2 className="text-base font-semibold">Import CSV Records</h2></div>
          <div className="flex flex-wrap gap-3 items-center">
            <select className="zx-input w-44" value={entity} onChange={(e) => setEntity(e.target.value as any)}>
              <option value="leads">Leads</option>
              <option value="contacts">Contacts</option>
            </select>
            <label className="zx-btn-outline cursor-pointer text-xs">
              <FileSpreadsheet className="h-4 w-4" /> Choose .csv file
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
            </label>
          </div>
          <textarea rows={7} className="zx-input font-mono text-xs" value={csv} onChange={(e) => setCsv(e.target.value)} />
          <div className="flex items-center justify-between">
            <p className="text-[11px] text-[var(--text-muted)]">Required headers: firstName, lastName, email</p>
            <button type="button" disabled={runImport.isPending || !can('data.import')} onClick={() => runImport.mutate()} className="zx-btn-primary">
              <Upload className="h-4 w-4" /> Start Import
            </button>
          </div>
          {result && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:bg-emerald-950/50 dark:border-emerald-900 dark:text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>Total: {result.totalRows ?? 0} · Imported: {result.successRows ?? result.importedCount ?? 0} · Failed: {result.failedRows ?? 0}</span>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="zx-card p-6 space-y-3">
            <div className="flex items-center gap-2"><Download className="h-5 w-5 text-emerald-600" /><h2 className="text-base font-semibold">Safe CSV Exports</h2></div>
            <p className="text-xs text-[var(--text-secondary)]">All exported cells neutralize spreadsheet formula prefixes (=, +, -, @).</p>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { label: 'Leads', href: '/api/v1/leads/export' },
                { label: 'Contacts', href: '/api/v1/contacts/export' },
                { label: 'Deals', href: '/api/v1/deals/export' },
                { label: 'Activities', href: '/api/v1/activities/export' },
              ].map((ex) => (
                <a key={ex.label} href={ex.href} className="zx-btn-outline text-xs justify-start">
                  <Download className="h-3.5 w-3.5 text-emerald-600" /> Export {ex.label}
                </a>
              ))}
            </div>
          </div>

          <div className="zx-card p-5">
            <h3 className="text-sm font-semibold mb-3">Recent Import Jobs</h3>
            <div className="space-y-2 text-xs">
              {jobs.length === 0 ? <p className="text-[var(--text-muted)]">No import jobs yet.</p> : jobs.map((j: any) => (
                <div key={j.id} className="flex items-center justify-between border-b border-[var(--divider-color)] pb-2 last:border-0">
                  <div>
                    <span className="font-medium uppercase">{j.entity || j.type}</span>
                    <div className="text-[10px] text-[var(--text-muted)]">{j.successRows}/{j.totalRows} rows</div>
                  </div>
                  <StatusBadge status={j.status} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}

export default function DataManagementPage() {
  return (
    <RequirePerm perm="data.import">
      <DataManagementPageInner />
    </RequirePerm>
  );
}
