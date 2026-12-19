/**
 * asyncJobRpc — IDE 后台任务快照与取消通道。
 *
 * 渲染层通过 POST 调用：`snapshot` 返回主进程任务与 worker 作业的合并快照，
 * `cancel` 按 jobId 中止运行中任务。worker 作业只可查询，取消返回不支持标记。
 */

import type { LogicFuncProps } from '../../router';
import {
  getIdeAsyncJobManager,
  listSubAgentJobViews,
} from '../../../aiRuntime/ide/chat/ideAsyncJobs';
import { buildIdeAsyncJobSnapshots } from '../../../aiRuntime/ide/chat/asyncJobSnapshotCore';
import type { IdeAsyncJobSnapshot } from '../../../aiRuntime/ide/chat/asyncJobSnapshotCore';
import type { IdeEvictedJob } from '../../../aiRuntime/ide/chat/asyncJobManagerCore';
import {
  summarizeJobFileChanges,
  type IdeAsyncJobFileChangeSummary,
} from '../../../aiRuntime/ide/chat/asyncJobFileChangeCore';
import { journalForThread } from '../../../aiRuntime/ide/chat/commit/changeJournalService';
import type { JournalRecord } from '../../../aiRuntime/ide/chat/commit/changeJournalCore';
import {
  hasWorkerAsyncJob,
  listWorkerAsyncJobSnapshots,
  mergeAsyncJobSnapshots,
} from '../../../aiRuntime/ide/chat/workerAsyncJobRegistry';

/** worker 作业取消不支持提示 */
const WORKER_CANCEL_UNSUPPORTED = 'worker background jobs do not support cancellation';

/** 编辑日志读取缓存时长（毫秒）：跟随轮询下避免逐拍全量读盘 */
const JOURNAL_CACHE_TTL_MS = 5_000;

/** 线程编辑日志缓存（线程 id → 读取时刻与记录） */
const journalCache = new Map<string, { at: number; records: JournalRecord[] }>();

/** 缓存线程数上限（超出淘汰最久未读取的线程，防长会话内存累积） */
const JOURNAL_CACHE_MAX_THREADS = 4;

/**
 * 写入线程日志缓存并按上限淘汰最旧项。
 * @param threadId 线程 id
 * @param now 读取时刻
 * @param records 编辑日志记录
 */
function cacheJournal(threadId: string, now: number, records: JournalRecord[]): void {
  journalCache.set(threadId, { at: now, records });
  if (journalCache.size <= JOURNAL_CACHE_MAX_THREADS) {
    return;
  }
  let oldestKey: string | null = null;
  let oldestAt = Number.POSITIVE_INFINITY;
  for (const [key, value] of journalCache) {
    if (value.at < oldestAt) {
      oldestAt = value.at;
      oldestKey = key;
    }
  }
  if (oldestKey && oldestKey !== threadId) {
    journalCache.delete(oldestKey);
  }
}

/**
 * 读取线程编辑日志（带短时缓存，读取失败按空记录处理）。
 * @param threadId 线程 id
 * @returns 编辑日志记录
 */
async function readJournalCached(threadId: string): Promise<JournalRecord[]> {
  const now = Date.now();
  const cached = journalCache.get(threadId);
  if (cached && now - cached.at < JOURNAL_CACHE_TTL_MS) {
    return cached.records;
  }
  try {
    const records = await journalForThread(threadId).read();
    cacheJournal(threadId, now, records);
    return records;
  } catch {
    return [];
  }
}

/** 后台任务 RPC 请求体 */
export type IdeAsyncJobRpcReq = {
  /** 动作：snapshot=任务快照 / cancel=取消任务 */
  action?: string;
  /** 取消目标任务 id */
  jobId?: string;
  /** 归属 owner（可选；提供后仅能读取/操作该 owner 的任务） */
  ownerId?: string;
  /** 归属线程（可选；ownerId 缺省时作为归属键） */
  threadId?: string;
};

/** 后台任务 RPC 响应 */
export interface IdeAsyncJobRpcResp {
  /** 是否成功 */
  ok: boolean;
  /** 是否已取消 */
  cancelled?: boolean;
  /** 是否属于当前不支持的操作 */
  unsupported?: boolean;
  /** 操作说明 */
  message?: string;
  /** 任务快照列表 */
  jobs?: IdeAsyncJobSnapshot[];
  /** 已驱逐任务墓碑（按 id 查询结果去向时返回） */
  evicted?: IdeEvictedJob;
  /** 失败原因 */
  error?: string;
}

/** 路由 props 别名 */
type Props = LogicFuncProps<IdeAsyncJobRpcReq, IdeAsyncJobRpcResp>;

/**
 * 解析请求归属键：优先 ownerId，缺省回退 threadId（owner 默认等于线程 id）。
 * @param body 请求体
 * @returns 归属键；未提供时返回 undefined
 */
function resolveOwnerScope(body: IdeAsyncJobRpcReq): string | undefined {
  const owner = typeof body.ownerId === 'string' ? body.ownerId.trim() : '';
  if (owner) {
    return owner;
  }
  const thread = typeof body.threadId === 'string' ? body.threadId.trim() : '';
  return thread || undefined;
}

/**
 * 生成墓碑提示文案（结果去向 + 回收原因）。
 * @param record 墓碑
 */
function formatEvictedMessage(record: IdeEvictedJob): string {
  const result = record.delivered
    ? 'its result was delivered'
    : record.reason === 'cleared'
      ? 'its undelivered result was cleared'
      : 'its result was never delivered';
  const gone =
    record.reason === 'cleared'
      ? 'its row was cleared'
      : 'its row has since expired';
  return `job ${record.id} [${record.type}] ${record.status}; ${result}; ${gone}`;
}

/**
 * 为任务来源附加文件变更摘要（无匹配变更时原样返回）。
 * @param source 任务来源字段
 * @param records 编辑日志记录
 * @param now 当前时刻
 */
function withFileChanges<T extends { startTime: number; endTime?: number; agentId?: string }>(
  source: T,
  records: readonly JournalRecord[],
  now: number,
): T & { fileChanges?: IdeAsyncJobFileChangeSummary } {
  const summary = summarizeJobFileChanges(
    records,
    {
      start: source.startTime,
      ...(source.endTime !== undefined ? { end: source.endTime } : {}),
      agent: source.agentId ?? 'main',
    },
    now,
  );
  return summary ? { ...source, fileChanges: summary } : source;
}

/**
 * 处理后台任务 RPC 动作（默认路由与单测共用）。
 * @param body 请求体
 */
export async function handleAsyncJobRpc(
  body: IdeAsyncJobRpcReq,
): Promise<IdeAsyncJobRpcResp> {
  const action = typeof body.action === 'string' ? body.action : '';
  const manager = getIdeAsyncJobManager();
  const ownerScope = resolveOwnerScope(body);
  if (action === 'snapshot') {
    const now = Date.now();
    // info 编辑日志按线程只读一次：本线程全部任务共享，避免逐任务重复读盘
    const records = ownerScope ? await readJournalCached(ownerScope) : [];
    // info 客户端状态与投递事件同口径：快照同时带出已投递/待投递标记与文件变更摘要
    const mainSources = manager
      ? manager
          .list()
          .filter((job) => !ownerScope || job.ownerId === ownerScope)
          .map((job) =>
            withFileChanges(
              { ...job, deliveryPending: manager.isDeliveryPending(job.id) },
              records,
              now,
            ),
          )
      : [];
    // info 指定归属时合并该线程子代理任务（任务树数据源），worker 作业不跨 owner 泄露
    const subAgentSources = ownerScope
      ? listSubAgentJobViews(ownerScope).map((view) => withFileChanges(view, records, now))
      : [];
    const workerJobs = ownerScope ? [] : listWorkerAsyncJobSnapshots();
    return {
      ok: true,
      jobs: mergeAsyncJobSnapshots(
        buildIdeAsyncJobSnapshots([...subAgentSources, ...mainSources]),
        workerJobs,
      ),
    };
  }
  if (action === 'cancel') {
    const jobId = typeof body.jobId === 'string' ? body.jobId.trim() : '';
    if (!jobId) {
      return { ok: false, error: 'jobId is required' };
    }
    // info 已驱逐任务返回墓碑（结果去向），而非仅报未找到
    const evicted = manager?.getEvictedJob(
      jobId,
      ownerScope ? { ownerId: ownerScope } : undefined,
    );
    if (evicted) {
      return {
        ok: true,
        cancelled: false,
        evicted,
        message: formatEvictedMessage(evicted),
      };
    }
    if (manager) {
      // info 指定归属时先核对任务 owner，跨 owner 不得取消
      const scopedJob = ownerScope ? manager.get(jobId) : undefined;
      const canCancel =
        ownerScope === undefined
          ? manager.cancel(jobId)
          : scopedJob?.ownerId === ownerScope && manager.cancel(jobId);
      if (canCancel) {
        return { ok: true, cancelled: true };
      }
    }
    if (hasWorkerAsyncJob(jobId)) {
      return {
        ok: true,
        cancelled: false,
        unsupported: true,
        message: WORKER_CANCEL_UNSUPPORTED,
      };
    }
    if (!manager) {
      return { ok: false, error: 'background jobs are unavailable' };
    }
    return { ok: false, error: `job not found or not running: ${jobId}` };
  }
  return { ok: false, error: `unknown action: ${action || '(empty)'}` };
}

/** /ide/async-job/rpc：后台任务快照与取消 */
export default async function (props: Props): Promise<IdeAsyncJobRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as IdeAsyncJobRpcReq;
  return handleAsyncJobRpc(body);
}
