/**
 * 后台任务日志（持久化 + 重启中断恢复）
 *
 * 口径：
 * - 只记录任务生命周期元信息（id / 线程 / 类型 / 标签 / 心跳 / 状态），不落命令正文与输出；
 * - 写盘串行且原子（由存储适配器保证），读路径带缓存；
 * - 启动时对「仍在运行」的记录给出中断结论，交给宿主投递中断回执。
 */

import { resolveReviveJobs, type PersistedJob } from './asyncJobReviveCore';
import type { IdeAsyncJobType } from './asyncJobManagerCore';

/** 任务状态 */
export type AsyncJobJournalStatus = 'running' | 'completed' | 'failed' | 'cancelled';

/** 日志记录来源（main=主进程任务行；worker=worker 作业登记表） */
export type AsyncJobJournalOrigin = 'main' | 'worker';

/** 日志记录 */
export interface AsyncJobJournalRecord {
  /** 任务 id */
  id: string;
  /** 归属线程 */
  threadId: string;
  /** 任务类型（bash 命令 / eval 内核执行 / task 子代理任务） */
  type: IdeAsyncJobType;
  /** 任务标签 */
  label: string;
  /** 记录来源（旧记录缺省按 main 处理） */
  origin?: AsyncJobJournalOrigin;
  /** 原轮模型 id */
  modelId?: string;
  /** 状态 */
  status: AsyncJobJournalStatus;
  /** 创建时间 */
  createdAt: number;
  /** 最近心跳 */
  lastHeartbeatAt: number;
  /** 结束时间 */
  endedAt?: number;
  /** 结果是否已投递或已被前台消费（重启对账跳过已投递结果） */
  delivered?: boolean;
}

/** 存储适配器 */
export interface AsyncJobJournalStorage {
  /** 读取全文（不存在返回 null） */
  read(): Promise<string | null>;
  /** 覆盖写入 */
  write(text: string): Promise<void>;
}

/** 日志选项 */
export interface AsyncJobJournalOptions {
  /** 最大保留条数 */
  maxRecords?: number;
  /** 已结束记录保留时长 */
  settledRetentionMs?: number;
}

/** 中断结论 */
export interface AsyncJobInterrupt {
  /** 原记录 */
  record: AsyncJobJournalRecord;
  /** 判定来源 */
  reason: 'resumed' | 'discarded';
}

/** 启动恢复结论 */
export interface AsyncJobRecoveryPlan {
  /** 需中断回执的任务 */
  interrupted: AsyncJobInterrupt[];
  /** 已结算但结果未投递、需补投一次的任务 */
  undelivered: AsyncJobJournalRecord[];
  /** 逐条说明 */
  notes: string[];
}

/** 后台任务日志 */
export interface AsyncJobJournal {
  /** 记录任务开始 */
  start(input: {
    id: string;
    threadId: string;
    /** 任务类型（bash 命令 / eval 内核执行 / task 子代理任务） */
    type: IdeAsyncJobType;
    label: string;
    modelId?: string;
    createdAt: number;
    /** 记录来源（缺省 main） */
    origin?: AsyncJobJournalOrigin;
  }): void;
  /** 批量心跳 */
  heartbeat(ids: readonly string[], now?: number): void;
  /** 记录结算 */
  settle(id: string, status: Exclude<AsyncJobJournalStatus, 'running'>, now?: number): void;
  /** 记录结果已投递（重启对账据此跳过已投递结果） */
  markDelivered(id: string, now?: number): Promise<void>;
  /** 全量记录 */
  list(): Promise<AsyncJobJournalRecord[]>;
  /** 运行中的记录 */
  active(): Promise<AsyncJobJournalRecord[]>;
  /** 有未投递结果的线程（供会话恢复规划识别待补投递范围） */
  pendingDeliveryThreadIds(): Promise<string[]>;
  /** 规划启动恢复（运行中记录 + 已结算未投递记录） */
  planInterrupted(now?: number, heartbeatTimeoutMs?: number): Promise<AsyncJobRecoveryPlan>;
  /** 清理过期与超量记录 */
  prune(now?: number): Promise<number>;
}

/** 默认最大条数 */
const DEFAULT_MAX_RECORDS = 200;

/** 默认已结束记录保留时长（24 小时） */
const DEFAULT_SETTLED_RETENTION_MS = 24 * 60 * 60 * 1000;

/** 校验记录形状 */
function isRecord(value: unknown): value is AsyncJobJournalRecord {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Partial<AsyncJobJournalRecord>;
  return (
    typeof record.id === 'string' &&
    typeof record.threadId === 'string' &&
    typeof record.type === 'string' &&
    typeof record.status === 'string' &&
    typeof record.createdAt === 'number' &&
    typeof record.lastHeartbeatAt === 'number'
  );
}

/**
 * 创建后台任务日志
 *
 * @param storage 存储适配器
 * @param options 选项
 * @returns 日志
 */
export function createAsyncJobJournal(
  storage: AsyncJobJournalStorage,
  options: AsyncJobJournalOptions = {},
): AsyncJobJournal {
  const maxRecords = Math.max(10, options.maxRecords ?? DEFAULT_MAX_RECORDS);
  const settledRetentionMs = options.settledRetentionMs ?? DEFAULT_SETTLED_RETENTION_MS;
  let cache: AsyncJobJournalRecord[] | null = null;
  let loadPromise: Promise<AsyncJobJournalRecord[]> | null = null;
  let mutateChain: Promise<void> = Promise.resolve();
  let writeChain: Promise<void> = Promise.resolve();

  /** 载入并缓存（单飞：并发调用共享同一次读取） */
  const ensureLoaded = (): Promise<AsyncJobJournalRecord[]> => {
    if (cache) return Promise.resolve(cache);
    if (!loadPromise) {
      loadPromise = (async () => {
        try {
          const text = await storage.read();
          const parsed: unknown = text ? JSON.parse(text) : [];
          cache = Array.isArray(parsed) ? parsed.filter(isRecord) : [];
        } catch {
          cache = [];
        }
        return cache;
      })();
    }
    return loadPromise;
  };

  /** 异步落盘（串行，失败吞掉） */
  const persist = (): void => {
    const snapshot = JSON.stringify(cache ?? []);
    writeChain = writeChain
      .then(() => storage.write(snapshot))
      .catch(() => undefined);
  };

  /** 串行更新记录（保证先 start 后 settle 的顺序） */
  const mutate = (apply: (records: AsyncJobJournalRecord[]) => void): Promise<void> => {
    mutateChain = mutateChain.then(async () => {
      const records = await ensureLoaded();
      apply(records);
      persist();
    });
    return mutateChain;
  };

  return {
    start(input) {
      void mutate((records) => {
        const existing = records.find((record) => record.id === input.id);
        if (existing) return;
        records.push({
          id: input.id,
          threadId: input.threadId,
          type: input.type,
          label: input.label,
          origin: input.origin ?? 'main',
          ...(input.modelId ? { modelId: input.modelId } : {}),
          status: 'running',
          createdAt: input.createdAt,
          lastHeartbeatAt: input.createdAt,
        });
      });
    },
    heartbeat(ids, now = Date.now()) {
      if (ids.length === 0) return;
      const target = new Set(ids);
      void mutate((records) => {
        for (const record of records) {
          if (record.status === 'running' && target.has(record.id)) {
            record.lastHeartbeatAt = now;
          }
        }
      });
    },
    settle(id, status, now = Date.now()) {
      void mutate((records) => {
        const record = records.find((item) => item.id === id);
        if (!record) return;
        record.status = status;
        record.endedAt = now;
        record.lastHeartbeatAt = now;
      });
    },
    markDelivered(id, now = Date.now()) {
      return mutate((records) => {
        const record = records.find((item) => item.id === id);
        if (!record) return;
        record.delivered = true;
        record.lastHeartbeatAt = now;
      });
    },
    list: () => ensureLoaded().then((records) => records.map((record) => ({ ...record }))),
    active: () =>
      ensureLoaded().then((records) =>
        records.filter((record) => record.status === 'running').map((record) => ({ ...record })),
      ),
    pendingDeliveryThreadIds: () =>
      ensureLoaded().then((records) => {
        const threads = new Set<string>();
        for (const record of records) {
          // worker 记录由登记表恢复；主进程已结算且未投递的记录需在重启后补一次
          if (
            record.origin !== 'worker' &&
            record.status !== 'running' &&
            record.status !== 'cancelled' &&
            record.delivered !== true
          ) {
            threads.add(record.threadId);
          }
        }
        return [...threads];
      }),
    async planInterrupted(now = Date.now(), heartbeatTimeoutMs = 5 * 60 * 1000) {
      const records = (await ensureLoaded()).filter((record) => record.origin !== 'worker');
      const byId = new Map(records.map((record) => [record.id, record]));
      const jobs: PersistedJob[] = records.map((record) => ({
        id: record.id,
        kind: record.type,
        threadId: record.threadId,
        createdAt: record.createdAt,
        lastHeartbeatAt: record.lastHeartbeatAt,
        status: record.status,
        delivered: record.delivered === true,
        ...(record.origin ? { origin: record.origin } : {}),
      }));
      const result = resolveReviveJobs(jobs, { policy: 'resume', heartbeatTimeoutMs, now });
      const interrupted: AsyncJobInterrupt[] = [];
      for (const job of result.resumed) {
        const record = byId.get(job.id);
        if (record) interrupted.push({ record, reason: 'resumed' });
      }
      for (const job of result.discarded) {
        const record = byId.get(job.id);
        // 已投递/已取消记录无需恢复，也不应再产生中断回执
        if (record && record.delivered !== true && record.status === 'running') {
          interrupted.push({ record, reason: 'discarded' });
        }
      }
      const undelivered = result.undelivered
        .map((job) => byId.get(job.id))
        .filter((record): record is AsyncJobJournalRecord => record !== undefined);
      return { interrupted, undelivered, notes: result.notes };
    },
    async prune(now = Date.now()) {
      let removed = 0;
      await mutate((records) => {
        for (let index = records.length - 1; index >= 0; index -= 1) {
          const record = records[index];
          if (record.status !== 'running' && record.endedAt !== undefined && now - record.endedAt > settledRetentionMs) {
            records.splice(index, 1);
            removed += 1;
          }
        }
        const settled = records.filter((record) => record.status !== 'running');
        if (settled.length > maxRecords) {
          const overflow = settled
            .sort((left, right) => (left.endedAt ?? left.createdAt) - (right.endedAt ?? right.createdAt))
            .slice(0, settled.length - maxRecords);
          const drop = new Set(overflow.map((record) => record.id));
          for (let index = records.length - 1; index >= 0; index -= 1) {
            if (drop.has(records[index].id)) {
              records.splice(index, 1);
              removed += 1;
            }
          }
        }
      });
      return removed;
    },
  };
}
