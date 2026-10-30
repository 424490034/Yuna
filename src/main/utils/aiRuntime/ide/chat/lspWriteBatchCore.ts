// info 内核 LSP 写批聚合：同一轮的多次写仅做直写同步，轮末统一 flush 采集诊断（omp getLspBatchRequest 等价物）
// info 聚合键 = threadId + 文件（同文件多次编辑只保留最后一次内容，避免重复采集）

/** 待 flush 的写条目（同文件仅保留最后一次） */
export interface LspWriteBatchEntry {
  /** 工作区根 */
  cwd: string;
  /** 文件绝对路径 */
  absPath: string;
  /** 最新全文内容 */
  content: string;
  /** 写入类型（write/edit；flush 采集时按 edit 档——非首写场景） */
  kind: 'write' | 'edit';
  /** 会话键（延迟诊断路由） */
  sessionKey: string;
}

/** 单线程批上限（防异常风暴撑爆内存） */
const MAX_PENDING_PER_THREAD = 64;

/** 批表（threadId → 文件路径 → 条目；同文件去重，后写覆盖前写） */
const batchByThread = new Map<string, Map<string, LspWriteBatchEntry>>();

/** 登记一次写（同文件覆盖；超过上限丢弃最旧登记） */
export function registerLspWrite(threadId: string, entry: LspWriteBatchEntry): void {
  if (!threadId) return;
  let pending = batchByThread.get(threadId);
  if (!pending) {
    pending = new Map<string, LspWriteBatchEntry>();
    batchByThread.set(threadId, pending);
  }
  // info 同文件覆盖：轮内多次编辑只保留最新内容（flush 一次采集即得最终态诊断）
  pending.delete(entry.absPath);
  pending.set(entry.absPath, entry);
  // info 超限丢弃最旧（Map 插入序即时间序）
  while (pending.size > MAX_PENDING_PER_THREAD) {
    const oldestKey = pending.keys().next().value;
    if (oldestKey === undefined) break;
    pending.delete(oldestKey);
  }
}

/** 原子取走全部待 flush 条目（轮末/轮中止统一采集；无待 flush 返回空数组） */
export function takeLspWriteBatch(threadId: string): LspWriteBatchEntry[] {
  const pending = batchByThread.get(threadId);
  if (!pending || pending.size === 0) {
    return [];
  }
  batchByThread.delete(threadId);
  return [...pending.values()];
}

/** 判断指定写是否应立即采集（批内无其他待 flush 写时=true；有则登记后等待轮末 flush） */
export function shouldFlushImmediately(threadId: string, absPath: string): boolean {
  const pending = batchByThread.get(threadId);
  if (!pending) return true;
  // info 仅当本文件是批内唯一登记时立即采集（同轮多写场景延迟到轮末）
  return pending.size <= 1 && pending.has(absPath);
}

/** 清理线程批状态（会话中止/删除时调用） */
export function clearLspWriteBatch(threadId: string): void {
  batchByThread.delete(threadId);
}
