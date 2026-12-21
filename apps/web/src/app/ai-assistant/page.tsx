'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Sparkles, Send, Plus, Lightbulb, Loader2 } from 'lucide-react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { toast } from 'sonner';
import { RequirePerm } from '@/components/RequirePerm';

const PROMPTS = [
  'Analyze my sales pipeline and highlight risks',
  'Which leads should I follow up with first?',
  'Summarize my overdue tasks and priorities',
  'How can we improve our win rate this quarter?',
];

function AiAssistantPageInner() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [threadId, setThreadId] = useState<string | null>(null);
  const [input, setInput] = useState('');

  const { data } = useQuery({
    queryKey: ['ai-conversations'],
    queryFn: () => apiFetch<any>('/ai/conversations'),
  });
  const threads: any[] = data?.conversations || [];
  const insights: any[] = data?.savedInsights || [];
  const activeId = threadId === '' ? null : (threadId || threads[0]?.id || null);

  const { data: activeThread } = useQuery({
    queryKey: ['ai-conv', activeId],
    queryFn: () => apiFetch<any>(`/ai/conversations/${activeId}`),
    enabled: !!activeId,
  });

  const send = useMutation({
    mutationFn: async (prompt: string) => {
      let cid = activeId;
      if (!cid) {
        const created = await apiFetch<any>('/ai/conversations', { method: 'POST', body: JSON.stringify({ title: prompt.slice(0, 48) }) });
        cid = created.id;
      }
      const res = await apiFetch<any>(`/ai/conversations/${cid}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: prompt }),
      });
      return { cid, res };
    },
    onSuccess: ({ cid }) => {
      setInput('');
      setThreadId(cid);
      qc.invalidateQueries({ queryKey: ['ai-conversations'] });
      qc.invalidateQueries({ queryKey: ['ai-conv', cid] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <DashboardShell>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <span className="h-8 w-8 rounded-lg bg-gradient-to-br from-[#064E3B] to-[#10B981] text-white flex items-center justify-center"><Sparkles className="h-4 w-4" /></span>
            {t('AI Assistant')}
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Mode: <strong>{data?.aiMode || 'DEMO_LOCAL'}</strong> — Live CRM-grounded intelligence (deterministic fallback when LLM API key is absent).
          </p>
        </div>
        <button type="button" onClick={() => setThreadId('')} className="zx-btn-primary text-xs">
          <Plus className="h-4 w-4" /> New Chat
        </button>
      </div>

      <div className="grid lg:grid-cols-12 gap-4 min-h-[600px]">
        <div className="lg:col-span-3 zx-card p-3 space-y-1.5 h-fit">
          <div className="px-2 py-1 text-[11px] font-semibold uppercase text-[var(--text-muted)]">Conversations</div>
          {threads.length === 0 ? (
            <p className="px-2 py-4 text-xs text-[var(--text-muted)]">Start a conversation below.</p>
          ) : (
            threads.map((th: any) => (
              <button
                key={th.id}
                type="button"
                onClick={() => setThreadId(th.id)}
                className={`w-full text-start rounded-lg px-3 py-2 text-xs font-medium transition truncate ${
                  activeId === th.id ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]'
                }`}
              >
                {th.title}
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-6 zx-card flex flex-col overflow-hidden">
          <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[500px]">
            {(!activeThread?.messages || activeThread.messages.length === 0) ? (
              <div className="py-10 text-center space-y-4">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60">
                  <Sparkles className="h-6 w-6" />
                </span>
                <div>
                  <h3 className="font-semibold text-[var(--text-primary)]">Ask ZENTRIX AI anything about your CRM</h3>
                  <p className="text-xs text-[var(--text-secondary)] mt-1">All prompts run server-side against your isolated workspace data.</p>
                </div>
                <div className="grid sm:grid-cols-2 gap-2 text-start max-w-md mx-auto">
                  {PROMPTS.map((p) => (
                    <button key={p} type="button" onClick={() => send.mutate(p)} className="rounded-xl border border-[var(--border-color)] p-2.5 text-xs hover:border-emerald-500/50 hover:bg-[var(--bg-secondary)] transition">
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              activeThread.messages.map((m: any) => (
                <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-[#059669] text-white'
                      : 'bg-[var(--bg-main)] border border-[var(--border-color)] text-[var(--text-primary)]'
                  }`}>
                    {m.content}
                  </div>
                </div>
              ))
            )}
            {send.isPending && (
              <div className="flex items-center gap-2 text-xs text-emerald-600"><Loader2 className="h-4 w-4 animate-spin" /> Analyzing your workspace data...</div>
            )}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); if (input.trim()) send.mutate(input.trim()); }} className="border-t border-[var(--divider-color)] p-3 flex gap-2">
            <input className="zx-input flex-1" placeholder="Ask about leads, deals, forecast, or follow-ups..." value={input} onChange={(e) => setInput(e.target.value)} />
            <button type="submit" disabled={!input.trim() || send.isPending} className="zx-btn-primary"><Send className="h-4 w-4" /></button>
          </form>
        </div>

        <div className="lg:col-span-3 space-y-3 h-fit">
          <div className="zx-card p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase text-[var(--text-muted)] flex items-center gap-1.5"><Lightbulb className="h-3.5 w-3.5 text-emerald-600" /> Saved Insights</h3>
            {insights.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">Insights appear here.</p>
            ) : insights.map((ins: any) => (
              <div key={ins.id} className="rounded-xl border border-[var(--border-color)] p-3 space-y-1">
                <div className="text-xs font-semibold">{ins.title}</div>
                <p className="text-[11px] text-[var(--text-secondary)]">{ins.content}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}

export default function AiAssistantPage() {
  return (
    <RequirePerm perm="ai.use">
      <AiAssistantPageInner />
    </RequirePerm>
  );
}
