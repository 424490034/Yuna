/** 官方 jobs Client 契约到 IDE 现有后台任务 RPC 的适配。 */

import { createSnapshotStore, type ObservableSnapshot } from '../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';

interface IdeJob {
  readonly id: string;
  readonly type: string;
  readonly status: 'running' | 'completed' | 'failed' | 'cancelled';
  readonly label: string;
  readonly startTime: number;
  readonly endTime?: number;
  readonly progressText?: string;
  readonly intent?: string;
}

export interface DshJobView {
  readonly id: string;
  readonly kind: string;
  readonly label: string;
  readonly owner?: string;
  readonly status: 'running' | 'completed' | 'failed' | 'cancelled';
  readonly progress?: string;
  readonly detail?: string;
  readonly startedAt: number;
  readonly finishedAt?: number;
  readonly output: { readonly total: number; readonly earliest: number };
}

export interface DshJobsSnapshot {
  readonly rows: Readonly<Record<string, readonly DshJobView[]>>;
  readonly observed: Readonly<Record<string, {
    readonly jobId: string;
    readonly text: string;
    readonly gapBefore: boolean;
    readonly streaming: boolean;
    readonly error?: string;
  }>>;
}

const state = createSnapshotStore<DshJobsSnapshot>({ rows: {}, observed: {} }, { flush: 'sync' });
const watched = new Set<string>();
const observed = new Map<string, { readonly sessionId?: string }>();
let eventSubscription: (() => void) | undefined;

function invokeJobs(payload: unknown): Promise<unknown> {
  const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
  if (!shell) return Promise.reject(new Error('IDE shell is unavailable'));
  return shell.invoke('dsh:asyncJobs', payload);
}

function project(sessionId: string, job: IdeJob): DshJobView {
  return {
    id: job.id,
    kind: job.type,
    label: job.label,
    owner: sessionId,
    status: job.status,
    ...(job.progressText ? { progress: job.progressText } : {}),
    ...(job.intent ? { detail: job.intent } : {}),
    startedAt: job.startTime,
    ...(job.endTime === undefined ? {} : { finishedAt: job.endTime }),
    output: { total: 0, earliest: 0 },
  };
}

async function refreshSession(sessionId: string): Promise<void> {
  const response = await invokeJobs({ action: 'snapshot', threadId: sessionId }) as {
    ok?: boolean;
    jobs?: readonly IdeJob[];
  };
  if (!watched.has(sessionId)) return;
  const rows = { ...state.getSnapshot().rows };
  if (response?.ok && Array.isArray(response.jobs) && response.jobs.length > 0) {
    rows[sessionId] = response.jobs.map((job) => project(sessionId, job));
  } else {
    delete rows[sessionId];
  }
  const observedNext = { ...state.getSnapshot().observed };
  for (const [id, target] of observed) {
    if (target.sessionId !== sessionId) continue;
    const row = rows[sessionId]?.find((item) => item.id === id);
    observedNext[id] = {
      jobId: id,
      text: row?.progress ?? '',
      gapBefore: false,
      streaming: row?.status === 'running',
      ...(row ? {} : { error: 'job observation ended' }),
    };
  }
  state.set({ rows, observed: observedNext });
}

async function refreshAll(): Promise<void> {
  await Promise.allSettled([...watched].map(refreshSession));
}

function ensureEvents(): void {
  if (eventSubscription || typeof window === 'undefined') return;
  eventSubscription = window.yunaShell?.subscribeChat?.((raw: unknown) => {
    const type = raw && typeof raw === 'object' ? (raw as { type?: unknown }).type : undefined;
    if (type === 'async_job_update') void refreshAll();
  });
}

export const dshJobsService: {
  readonly state: ObservableSnapshot<DshJobsSnapshot>;
  watchRows(sessionId: string): () => void;
  observe(sessionId: string | undefined, jobId: string): () => void;
  kill(sessionId: string, jobId: string): Promise<unknown>;
} = {
  state,
  watchRows(sessionId: string): () => void {
    ensureEvents();
    watched.add(sessionId);
    void refreshSession(sessionId);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      watched.delete(sessionId);
      const rows = { ...state.getSnapshot().rows };
      delete rows[sessionId];
      state.set({ rows, observed: state.getSnapshot().observed });
    };
  },
  observe(sessionId: string | undefined, jobId: string): () => void {
    ensureEvents();
    observed.set(jobId, { sessionId });
    if (sessionId) void refreshSession(sessionId);
    state.set({
      rows: state.getSnapshot().rows,
      observed: {
        ...state.getSnapshot().observed,
        [jobId]: { jobId, text: '', gapBefore: false, streaming: true },
      },
    });
    return () => {
      observed.delete(jobId);
      const observedNext = { ...state.getSnapshot().observed };
      delete observedNext[jobId];
      state.set({ rows: state.getSnapshot().rows, observed: observedNext });
    };
  },
  async kill(sessionId: string, jobId: string): Promise<unknown> {
    try {
      const response = await invokeJobs({ action: 'cancel', threadId: sessionId, jobId }) as {
        ok?: boolean;
        cancelled?: boolean;
        error?: string;
        message?: string;
      };
      if (response?.ok === false) {
        return { ok: false, error: { code: 'job/not-found', message: response.error || 'background job not found' } };
      }
      await refreshSession(sessionId);
      return { ok: true, value: { outcome: response?.cancelled ? 'requested' : 'already-finished' } };
    } catch (error) {
      return { ok: false, error: { code: 'gateway/internal', message: error instanceof Error ? error.message : String(error) } };
    }
  },
};
