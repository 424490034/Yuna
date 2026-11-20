/**
 * proToolJobStoreCore — 专业工具任务存储
 *
 * 负责任务条目、快照查询与有界终态历史，不参与调度和执行。
 */

import { randomUUID } from 'node:crypto';
import {
  PRO_TOOL_JOB_DEFAULT_MAX_HISTORY,
  type ProToolJobRequest,
  type ProToolJobListFilter,
  type ProToolJobSnapshot,
} from './proToolJobServiceTypes';
import {
  cloneJobSnapshot,
  isTerminalJobStatus,
  normalizeJobLimit,
  normalizeJobStatuses,
  type ProToolJobOutcome,
  type ProToolJobPreparedRequest,
  type ProToolJobPreparation,
} from './proToolJobServiceSupport';

/** 内部任务条目 */
export interface ProToolJobEntry {
  /** 对外快照 */
  snapshot: ProToolJobSnapshot;
  /** 取消控制器 */
  controller: AbortController;
  /** 终态完成承诺 */
  completion: Promise<ProToolJobSnapshot | null>;
  /** 完成承诺的结算函数 */
  resolveCompletion: (snapshot: ProToolJobSnapshot | null) => void;
  /** 守卫通过后的执行请求 */
  request: ProToolJobPreparedRequest | null;
  /** 是否已进入终态 */
  settled: boolean;
}

/** 专业工具任务存储 */
export class ProToolJobStore {
  /** 任务表（插入顺序即提交顺序） */
  private readonly jobs = new Map<string, ProToolJobEntry>();
  /** 终态任务标识顺序 */
  private readonly terminalOrder: string[] = [];
  /** 终态历史保留上限 */
  private readonly maxHistory: number;

  /** 创建任务存储 */
  constructor(maxHistory: number) {
    this.maxHistory = normalizeJobLimit(maxHistory, PRO_TOOL_JOB_DEFAULT_MAX_HISTORY);
  }

  /** 当前保留的任务总数 */
  get size(): number {
    return this.jobs.size;
  }

  /** 创建内部任务条目与完成承诺 */
  createEntry(request: ProToolJobRequest, preparation: ProToolJobPreparation): ProToolJobEntry {
    let resolveCompletion: (snapshot: ProToolJobSnapshot | null) => void = () => undefined;
    const completion = new Promise<ProToolJobSnapshot | null>((resolve) => {
      resolveCompletion = resolve;
    });
    // 先按接受状态取值，避免联合类型在快照对象里失去收窄
    const timeoutMs = preparation.accepted ? preparation.request.timeoutMs : preparation.timeoutMs;
    const maxOutputBytes = preparation.accepted ? preparation.request.maxOutputBytes : preparation.maxOutputBytes;
    const summary = preparation.accepted ? preparation.request.summary : preparation.summary;
    const preparedRequest = preparation.accepted ? preparation.request : null;
    return {
      snapshot: {
        id: randomUUID(),
        tool: request.tool,
        status: 'queued',
        submittedAt: Date.now(),
        startedAt: null,
        finishedAt: null,
        timeoutMs,
        maxOutputBytes,
        request: summary,
        result: null,
        failure: null,
      },
      controller: new AbortController(),
      completion,
      resolveCompletion,
      request: preparedRequest,
      settled: false,
    };
  }

  /** 写入任务条目 */
  add(entry: ProToolJobEntry): void {
    this.jobs.set(entry.snapshot.id, entry);
  }

  /** 获取任务条目 */
  get(jobId: string): ProToolJobEntry | undefined {
    return this.jobs.get(jobId);
  }

  /** 获取全部任务条目（提交顺序） */
  entries(): ProToolJobEntry[] {
    return Array.from(this.jobs.values());
  }

  /** 查询单个任务快照 */
  status(jobId: string): ProToolJobSnapshot | null {
    const entry = this.jobs.get(jobId);
    return entry ? cloneJobSnapshot(entry.snapshot) : null;
  }

  /** 按提交时间倒序列出任务 */
  list(filter?: ProToolJobListFilter): ProToolJobSnapshot[] {
    const statuses = normalizeJobStatuses(filter?.status);
    const limit = normalizeJobLimit(filter?.limit, this.maxHistory);
    const entries = this.entries().filter((entry) => !statuses || statuses.includes(entry.snapshot.status));
    const selected = entries.slice(Math.max(0, entries.length - limit));
    return selected.reverse().map((entry) => cloneJobSnapshot(entry.snapshot));
  }

  /** 等待任务进入终态；任务已淘汰时返回 null */
  async wait(jobId: string): Promise<ProToolJobSnapshot | null> {
    const entry = this.jobs.get(jobId);
    if (!entry) {
      return null;
    }
    if (entry.settled) {
      return cloneJobSnapshot(entry.snapshot);
    }
    return entry.completion;
  }

  /** 结算任务并裁剪历史 */
  settle(entry: ProToolJobEntry, outcome: ProToolJobOutcome): void {
    if (entry.settled) {
      return;
    }
    entry.settled = true;
    entry.snapshot.status = outcome.status;
    entry.snapshot.finishedAt = Date.now();
    entry.snapshot.result = outcome.result;
    entry.snapshot.failure = outcome.failure;
    entry.resolveCompletion(cloneJobSnapshot(entry.snapshot));
    this.terminalOrder.push(entry.snapshot.id);
    while (this.terminalOrder.length > this.maxHistory) {
      const oldest = this.terminalOrder.shift();
      if (!oldest) {
        return;
      }
      const evicted = this.jobs.get(oldest);
      if (evicted && evicted.settled && isTerminalJobStatus(evicted.snapshot.status)) {
        this.jobs.delete(oldest);
      }
    }
  }

  /** 清空全部任务与历史 */
  clear(): void {
    this.jobs.clear();
    this.terminalOrder.length = 0;
  }
}
