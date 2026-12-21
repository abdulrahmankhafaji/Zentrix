'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, XCircle, Send, Trash2, Upload, Download } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { StatusBadge, LoadingState, ErrorState } from '@/components/ui/primitives';
import { apiFetch, formatCurrency } from '@/lib/api';
import { toast } from 'sonner';
import { useCan } from '@/lib/permissions';

export default function DealDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const can = useCan();

  const { data: deal, isLoading, error, refetch } = useQuery({
    queryKey: ['deal', id],
    queryFn: () => apiFetch<any>(`/deals/${id}`),
  });
  const { data: board } = useQuery({
    queryKey: ['deals-board'],
    queryFn: () => apiFetch<any>('/deals'),
  });
  const stages: any[] = board?.pipeline?.stages || [];

  const move = useMutation({
    mutationFn: (stageId: string) => apiFetch(`/deals/${id}/move-stage`, { method: 'POST', body: JSON.stringify({ stageId }) }),
    onSuccess: () => { toast.success('Stage updated'); qc.invalidateQueries({ queryKey: ['deal', id] }); },
  });
  const markWon = useMutation({
    mutationFn: () => apiFetch(`/deals/${id}/mark-won`, { method: 'POST' }),
    onSuccess: () => { toast.success('Deal marked Won!'); qc.invalidateQueries({ queryKey: ['deal', id] }); },
  });
  const markLost = useMutation({
    mutationFn: () => apiFetch(`/deals/${id}/mark-lost`, { method: 'POST', body: JSON.stringify({ reason: 'Closed Lost via UI' }) }),
    onSuccess: () => { toast.success('Deal marked Lost'); qc.invalidateQueries({ queryKey: ['deal', id] }); },
  });
  const addNote = useMutation({
    mutationFn: () => apiFetch(`/deals/${id}/notes`, { method: 'POST', body: JSON.stringify({ content: note }) }),
    onSuccess: () => { toast.success('Note logged'); setNote(''); qc.invalidateQueries({ queryKey: ['deal', id] }); },
  });
  const del = useMutation({
    mutationFn: () => apiFetch(`/deals/${id}`, { method: 'DELETE' }),
    onSuccess: () => { toast.success('Deal deleted'); router.push('/pipeline'); },
  });

  return (
    <DashboardShell>
      {isLoading ? <LoadingState /> : error ? <ErrorState message={(error as Error).message} onRetry={() => refetch()} /> : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Link href="/pipeline" className="zx-btn-outline p-2"><ArrowLeft className="h-4 w-4 rtl:rotate-180" /></Link>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-bold">{deal.name}</h1>
                  <StatusBadge status={deal.status} />
                </div>
                <p className="text-xs text-[var(--text-secondary)]">{deal.company?.name || 'Direct Account'} · {formatCurrency(deal.value)}</p>
              </div>
            </div>
            <div className="flex gap-2">
              {deal.status !== 'WON' && can('deals.update') && <button type="button" onClick={() => markWon.mutate()} className="zx-btn-primary text-xs"><CheckCircle2 className="h-4 w-4" /> Mark Won</button>}
              {deal.status !== 'LOST' && can('deals.update') && <button type="button" onClick={() => markLost.mutate()} className="zx-btn-outline text-xs"><XCircle className="h-4 w-4 text-rose-500" /> Mark Lost</button>}
              {can('deals.delete') && <button type="button" onClick={() => del.mutate()} className="zx-btn-danger text-xs"><Trash2 className="h-4 w-4" /></button>}
            </div>
          </div>

          {stages.length > 0 && (
            <div className="zx-card p-3 flex gap-1.5 overflow-x-auto">
              {stages.map((st: any) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => move.mutate(st.id)}
                  className={`flex-1 min-w-[110px] rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    deal.stageId === st.id ? 'text-white shadow-sm' : 'bg-[var(--bg-main)] text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]'
                  }`}
                  style={deal.stageId === st.id ? { backgroundColor: st.color } : undefined}
                >
                  {st.name}
                </button>
              ))}
            </div>
          )}

          <div className="grid lg:grid-cols-12 gap-5">
            <div className="lg:col-span-4 zx-card p-5 space-y-3 text-sm">
              <h2 className="font-semibold">Deal Summary</h2>
              <div className="flex justify-between"><span className="text-[var(--text-muted)]">Value</span><span className="font-bold text-emerald-600 tabular-nums">{formatCurrency(deal.value)}</span></div>
              <div className="flex justify-between"><span className="text-[var(--text-muted)]">Probability</span><span className="font-semibold">{deal.probability}%</span></div>
              <div className="flex justify-between"><span className="text-[var(--text-muted)]">Priority</span><StatusBadge status={deal.priority} /></div>
              <div className="flex justify-between"><span className="text-[var(--text-muted)]">Expected Close</span><span>{deal.expectedCloseDate ? new Date(deal.expectedCloseDate).toLocaleDateString() : 'TBD'}</span></div>
              <div className="flex justify-between"><span className="text-[var(--text-muted)]">Owner</span><span>{deal.owner ? `${deal.owner.firstName} ${deal.owner.lastName}` : '—'}</span></div>
            </div>
            <div className="lg:col-span-8 zx-card p-5 space-y-4">
              <h2 className="font-semibold">Deal Notes & History</h2>
              <div className="flex gap-2">
                <input className="zx-input flex-1" placeholder="Log a call summary or deal note..." value={note} onChange={(e) => setNote(e.target.value)} />
                <button type="button" disabled={!note.trim()} onClick={() => addNote.mutate()} className="zx-btn-primary"><Send className="h-4 w-4" /></button>
              </div>
              <div className="space-y-2.5">
                {(deal.notes || deal.dealNotes || deal.activities || []).map((a: any, idx: number) => (
                  <div key={a.id || idx} className="rounded-xl border border-[var(--border-color)] p-3 text-sm">
                    <div className="text-xs text-[var(--text-primary)]">{a.content || a.summary || a.description}</div>
                    {a.createdAt && <div className="text-[10px] text-[var(--text-muted)] mt-1">{new Date(a.createdAt).toLocaleString()}</div>}
                  </div>
                ))}
              </div>
            </div>
            <div className="lg:col-span-4 zx-card p-5 space-y-3">
              <h2 className="font-semibold">Attachments</h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Scanned on upload. Files the scanner flags are quarantined and cannot be downloaded.
              </p>
              {can('files.upload') && (
                <label className="zx-btn-outline text-xs cursor-pointer inline-flex">
                  <Upload className="h-3.5 w-3.5" /> Upload file
                  <input
                    type="file"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        const body = await file.arrayBuffer();
                        // Raw upload: the API takes the bytes with the filename in a
                        // header, so it is not JSON and goes through fetch directly.
                        const res = await fetch(`/api/v1/deals/${id}/attachments`, {
                          method: 'POST',
                          credentials: 'include',
                          headers: { 'content-type': 'application/octet-stream', 'x-file-name': file.name },
                          body,
                        });
                        if (!res.ok) {
                          const err = await res.json().catch(() => ({}));
                          throw new Error(err.message || `Upload failed (${res.status})`);
                        }
                        toast.success('File uploaded');
                        qc.invalidateQueries({ queryKey: ['deal', id] });
                      } catch (err: any) {
                        toast.error(err.message);
                      } finally {
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
              )}
              <div className="space-y-2">
                {(deal.attachments || []).length === 0 && (
                  <div className="text-xs text-[var(--text-muted)]">No files yet.</div>
                )}
                {(deal.attachments || []).map((f: any) => (
                  <div key={f.id} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-color)] px-3 py-2">
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{f.fileName}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {Math.round((f.fileSize || 0) / 1024)} KB
                        {f.fileAsset?.scanStatus === 'UNSCANNED' ? ' · not scanned' : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      {can('files.view') && (
                        <a href={`/api/v1/files/${f.fileAssetId || f.fileAsset?.id}`} className="p-1.5 text-[var(--text-muted)] hover:text-emerald-600" title="Download">
                          <Download className="h-4 w-4" />
                        </a>
                      )}
                      {can('files.delete') && (
                        <button
                          type="button"
                          title="Delete"
                          onClick={async () => {
                            try {
                              await apiFetch(`/files/${f.fileAssetId || f.fileAsset?.id}`, { method: 'DELETE' });
                              toast.success('File deleted');
                              qc.invalidateQueries({ queryKey: ['deal', id] });
                            } catch (err: any) {
                              toast.error(err.message);
                            }
                          }}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </DashboardShell>
  );
}
