/**
 * 流式修复分发与文件所有权（CL2）
 * 诊断分批到达即派发；同文件在任一时刻只归属一个代理，迟到诊断优先转交原代理，
 * 交付不成功则挂账到原代理释放后再派新代理；支持暂停/恢复/取消。
 */
import { estimateDiagnosticBytes, groupDiagnosticsByFile } from './balanceCore';
import type {
  CleanseStreamDispatcher,
  CleanseStreamDispatchOptions,
  CleanseStreamDispatchResult,
  CleanseOwnershipConflict,
} from './streamDispatchTypes';
import type {
  CleanseDiagnostic,
  CleanseDispatchResult,
  CleanseFileIssues,
  CleanseRepairBatch,
} from './types';
import { diagnosticKey } from './types';

/** 缺省并发上限（与其他分发路径保持一致） */
const DEFAULT_CONCURRENCY = 3;

/** 在跑代理的文件所有权记录 */
interface OwnerEntry {
  /** 代理序号（从 1 起） */
  worker: number;
  /** 挂账未投递的迟到诊断 */
  held: CleanseDiagnostic[];
  /** 是否有一次转交正在途中 */
  sending: boolean;
  /** 代理是否已结束并释放文件 */
  released: boolean;
}

/**
 * 创建流式分发器
 *
 * @param options 执行器、并发与控制器依赖
 * @returns 流式分发器
 */
export function createCleanseStreamDispatcher(options: CleanseStreamDispatchOptions): CleanseStreamDispatcher {
  const maxConcurrency = Math.max(1, Math.floor(options.maxConcurrency ?? DEFAULT_CONCURRENCY));
  const round = Math.max(1, Math.floor(options.round ?? 1));
  const pending = new Map<string, CleanseDiagnostic[]>();
  const owned = new Map<string, OwnerEntry>();
  const inFlight = new Map<number, Promise<void>>();
  const followUps = new Set<Promise<void>>();
  const seen = new Set<string>();
  const batches: CleanseRepairBatch[] = [];
  const outcomes: CleanseDispatchResult['outcomes'] = [];
  const failedBatches: number[] = [];
  const conflicts: CleanseOwnershipConflict[] = [];
  let workers = 0;
  let paused = false;
  let cancelled = false;
  let settled = false;
  let resolveDone: (result: CleanseStreamDispatchResult) => void = () => undefined;
  const donePromise = new Promise<CleanseStreamDispatchResult>((resolve) => {
    resolveDone = resolve;
  });

  /** 冲突记账并透传回调 */
  const recordConflict = (conflict: CleanseOwnershipConflict): void => {
    conflicts.push(conflict);
    options.onConflict?.(conflict);
  };

  /** 取消（幂等） */
  const cancel = (): void => {
    if (cancelled) return;
    cancelled = true;
    for (const entry of owned.values()) {
      for (const diagnostic of entry.held.splice(0)) {
        recordConflict({ file: diagnostic.file ?? '', worker: entry.worker, action: 'cancelled' });
      }
    }
    settleIfDone();
  };

  /** 满足收尾条件时兑现 done（取消需等在跑批次收尾） */
  function settleIfDone(): void {
    if (settled) return;
    const drained = inFlight.size === 0 && followUps.size === 0;
    if (!drained) return;
    if (!cancelled && (paused || pending.size > 0)) return;
    settled = true;
    resolveDone({
      outcomes: [...outcomes].sort((left, right) => left.batchIndex - right.batchIndex),
      failedBatches: [...failedBatches].sort((left, right) => left - right),
      aborted: cancelled,
      batches,
      conflicts,
      pending: [...pending.values()].flat(),
    });
  }

  /** 队列非空且有空闲槽位时持续派发 */
  const pump = (): void => {
    if (cancelled || paused) return;
    while (pending.size > 0 && inFlight.size < maxConcurrency) {
      const batch = takeBatch();
      if (!batch) break;
      launch(batch);
    }
    settleIfDone();
  };

  /** 从队列按权重预算取一批（同文件组不拆分） */
  const takeBatch = (): CleanseRepairBatch | undefined => {
    const groups = groupDiagnosticsByFile([...pending.values()].flat());
    if (groups.length === 0) return undefined;
    const totalWeight = groups.reduce((sum, group) => sum + group.weight, 0);
    const budget = totalWeight / maxConcurrency;
    const batchGroups: CleanseFileIssues[] = [];
    let weight = 0;
    for (const group of groups) {
      if (batchGroups.length > 0 && weight >= budget) break;
      batchGroups.push(group);
      weight += group.weight;
      pending.delete(group.file ?? '');
    }
    const diagnostics = batchGroups.flatMap(group => group.diagnostics);
    return {
      index: batches.length,
      groups: batchGroups,
      diagnostics,
      diagnosticCount: diagnostics.length,
      bytes: diagnostics.reduce((sum, diagnostic) => sum + estimateDiagnosticBytes(diagnostic), 0),
      weight,
    };
  };

  /** 派发一个批次并把其文件登记到该代理名下 */
  const launch = (batch: CleanseRepairBatch): void => {
    workers += 1;
    const worker = workers;
    const entry: OwnerEntry = { worker, held: [], sending: false, released: false };
    for (const group of batch.groups) owned.set(group.file ?? '', entry);
    batches.push(batch);
    options.onProgress?.({
      type: 'batch-start',
      round,
      batchIndex: batch.index,
      totalBatches: batches.length,
      activeBefore: inFlight.size,
      activeAfter: inFlight.size + 1,
    });
    const task = options.executor
      .run(batch, worker)
      .catch(
        (error: unknown): CleanseDispatchResult['outcomes'][number] => ({
          batchIndex: batch.index,
          success: false,
          output: '',
          error: error instanceof Error ? error.message : String(error),
        }),
      )
      .then(outcome => {
        inFlight.delete(worker);
        if (!outcome.success) failedBatches.push(batch.index);
        outcomes.push(outcome);
        options.onProgress?.({
          type: 'batch-finish',
          round,
          batchIndex: batch.index,
          totalBatches: batches.length,
          activeBefore: inFlight.size + 1,
          activeAfter: inFlight.size,
          success: outcome.success,
        });
        release(entry, batch);
      });
    inFlight.set(worker, task);
  };

  /** 代理结束：释放文件所有权，挂账诊断转回队列并补位派发 */
  const release = (entry: OwnerEntry, batch: CleanseRepairBatch): void => {
    entry.released = true;
    for (const group of batch.groups) {
      if (owned.get(group.file ?? '') === entry) owned.delete(group.file ?? '');
    }
    const leftovers = entry.held.splice(0);
    const touched = new Set<OwnerEntry>();
    for (const diagnostic of leftovers) route(diagnostic, touched);
    for (const late of touched) trySend(late);
    pump();
  };

  /** 把一条诊断路由到原代理挂账或待派队列 */
  const route = (diagnostic: CleanseDiagnostic, touched: Set<OwnerEntry>): void => {
    const fileKey = diagnostic.file ?? '';
    const owner = owned.get(fileKey);
    if (owner) {
      owner.held.push(diagnostic);
      recordConflict({
        file: fileKey,
        worker: owner.worker,
        action: options.followUp ? 'steered' : 'requeued',
      });
      touched.add(owner);
      return;
    }
    const queue = pending.get(fileKey);
    if (queue) queue.push(diagnostic);
    else pending.set(fileKey, [diagnostic]);
  };

  /** 尝试把挂账诊断转交原代理（每代理同时只允许一次在途） */
  const trySend = (entry: OwnerEntry): void => {
    const followUp = options.followUp;
    if (!followUp || entry.sending || entry.released || entry.held.length === 0) return;
    const batch = entry.held.splice(0);
    entry.sending = true;
    const send = followUp(entry.worker, batch)
      .catch(() => false)
      .then(delivered => {
        entry.sending = false;
        followUps.delete(send);
        if (delivered) {
          trySend(entry);
        } else if (entry.released) {
          // info 代理已结束：转回队列，由新代理接手
          const touched = new Set<OwnerEntry>();
          for (const diagnostic of batch) route(diagnostic, touched);
          for (const late of touched) trySend(late);
        } else {
          // info 保留挂账，下一次喂入或释放时重试
          entry.held.unshift(...batch);
        }
        pump();
      });
    followUps.add(send);
  };

  options.signal?.addEventListener('abort', cancel, { once: true });

  return {
    control: {
      pause: () => {
        paused = true;
      },
      resume: () => {
        paused = false;
        pump();
      },
      cancel,
    },
    push: (diagnostics: readonly CleanseDiagnostic[]) => {
      if (cancelled) return;
      const touched = new Set<OwnerEntry>();
      for (const diagnostic of diagnostics) {
        const key = diagnosticKey(diagnostic);
        if (seen.has(key)) continue;
        seen.add(key);
        route(diagnostic, touched);
      }
      for (const entry of touched) trySend(entry);
      pump();
    },
    done: () => donePromise,
  };
}
