/**
 * host 侧增量 op 日志：追加、压缩剪枝、重放幂等与 resync 判定。
 * 日志只保留最近一段操作，超出预算后推进 baseSeq，落后于 baseSeq 的 guest 必须重新收快照。
 */
import { estimateJsonBytes } from './queueCore';
import type { CollabEntry, CollabOp, CollabShareScope } from './types';

/** 日志预算 */
export interface CollabOpLogLimits {
  /** 最大操作数 */
  maxOps: number;
  /** 最大估算字节数 */
  maxBytes: number;
}

/** 默认日志预算 */
export const DEFAULT_OP_LOG_LIMITS: CollabOpLogLimits = {
  maxOps: 500,
  maxBytes: 256 * 1024,
};

/** 增量日志状态 */
export interface CollabOpLog {
  /** 当前保留的操作 */
  ops: CollabOp[];
  /** 当前可用的最小序号 */
  baseSeq: number;
  /** 下一个待分配序号 */
  nextSeq: number;
  /** 当前估算字节数 */
  bytes: number;
  /** 预算 */
  limits: CollabOpLogLimits;
}

/** 追加结果 */
export interface CollabAppendOpResult {
  /** 是否接纳 */
  accepted: boolean;
  /** 因压缩被丢弃的序号 */
  droppedSeqs: number[];
  /** 是否重复序号 */
  duplicate: boolean;
}

/** 创建空日志 */
export function createOpLog(limits: CollabOpLogLimits = DEFAULT_OP_LOG_LIMITS): CollabOpLog {
  return {
    ops: [],
    baseSeq: 1,
    nextSeq: 1,
    bytes: 0,
    limits: {
      maxOps: Math.max(1, Math.floor(limits.maxOps)),
      maxBytes: Math.max(1, Math.floor(limits.maxBytes)),
    },
  };
}

/** 估算单个操作的字节数 */
function opBytes(op: CollabOp): number {
  return estimateJsonBytes(op);
}

/** 从条目中提取稳定 id */
export function entryIdOf(entry: CollabEntry, fallback: string): string {
  const value = entry.id;
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

/** 追加操作并按预算剪枝队首 */
export function appendOp(log: CollabOpLog, op: CollabOp): CollabAppendOpResult {
  if (op.seq < log.nextSeq) {
    return { accepted: false, droppedSeqs: [], duplicate: true };
  }
  log.ops.push(op);
  log.bytes += opBytes(op);
  log.nextSeq = Math.max(log.nextSeq, op.seq + 1);
  const droppedSeqs: number[] = [];
  while (log.ops.length > log.limits.maxOps || log.bytes > log.limits.maxBytes) {
    const removed = log.ops.shift();
    if (!removed) {
      break;
    }
    log.bytes = Math.max(0, log.bytes - opBytes(removed));
    log.baseSeq = Math.max(log.baseSeq, removed.seq + 1);
    droppedSeqs.push(removed.seq);
  }
  return { accepted: true, droppedSeqs, duplicate: false };
}

/** 把一批新条目转换为追加操作并写入日志 */
export function appendEntryOps(
  log: CollabOpLog,
  entries: readonly CollabEntry[],
): { ops: CollabOp[]; droppedSeqs: number[] } {
  const ops: CollabOp[] = [];
  const droppedSeqs: number[] = [];
  for (const entry of entries) {
    const seq = log.nextSeq;
    const entryId = entryIdOf(entry, `entry-${seq}`);
    const op: CollabOp = { seq, kind: 'entry-append', entryId, entry };
    const result = appendOp(log, op);
    if (result.accepted) {
      ops.push(op);
      droppedSeqs.push(...result.droppedSeqs);
    }
  }
  return { ops, droppedSeqs };
}

/** guest 需要重新收快照：日志起点已越过 guest 进度，或 guest 进度超前 */
export function needsResync(log: CollabOpLog, guestSeq: number): boolean {
  if (guestSeq > log.nextSeq - 1) {
    return true;
  }
  return guestSeq + 1 < log.baseSeq;
}

/** 取出 guest 尚未收到的操作 */
export function opsAfter(log: CollabOpLog, guestSeq: number): CollabOp[] {
  return log.ops.filter((op) => op.seq > guestSeq);
}

/** guest 侧副本状态 */
export interface CollabReplicaState {
  /** 已应用条目 */
  entries: CollabEntry[];
  /** 已应用的最大序号 */
  lastSeq: number;
  /** 已应用条目 id 集合（幂等去重） */
  entryIds: Set<string>;
  /** 当前共享范围 */
  scope: CollabShareScope;
}

/** 创建空副本状态 */
export function createReplicaState(scope: CollabShareScope = 'session'): CollabReplicaState {
  return { entries: [], lastSeq: 0, entryIds: new Set<string>(), scope };
}

/** 重放结果 */
export interface CollabReplayResult {
  /** 新应用操作数 */
  applied: number;
  /** 跳过（重复/过期）操作数 */
  skipped: number;
  /** 应用后的最大序号 */
  lastSeq: number;
  /** 应用后的共享范围 */
  scope: CollabShareScope;
}

/** 幂等重放操作：重复序号与重复条目 id 都跳过 */
export function replayOps(state: CollabReplicaState, ops: readonly CollabOp[]): CollabReplayResult {
  let applied = 0;
  let skipped = 0;
  for (const op of [...ops].sort((a, b) => a.seq - b.seq)) {
    if (op.seq <= state.lastSeq) {
      skipped += 1;
      continue;
    }
    if (op.kind === 'entry-append') {
      if (!op.entry) {
        skipped += 1;
        state.lastSeq = op.seq;
        continue;
      }
      const entryId = op.entryId ?? entryIdOf(op.entry, `entry-${op.seq}`);
      if (state.entryIds.has(entryId)) {
        const index = state.entries.findIndex((item, position) => entryIdOf(item, `entry-${position}`) === entryId);
        if (index >= 0) {
          state.entries[index] = op.entry;
          state.lastSeq = op.seq;
          applied += 1;
          continue;
        }
      }
      state.entries.push(op.entry);
      state.entryIds.add(entryId);
      state.lastSeq = op.seq;
      applied += 1;
      continue;
    }
    if (op.kind === 'scope-update' && op.scope) {
      state.scope = op.scope;
      state.lastSeq = op.seq;
      applied += 1;
      continue;
    }
    skipped += 1;
    state.lastSeq = op.seq;
  }
  return { applied, skipped, lastSeq: state.lastSeq, scope: state.scope };
}

/** 用快照重置副本（换房或 resync） */
export function resetReplicaWithEntries(
  state: CollabReplicaState,
  entries: readonly CollabEntry[],
  lastSeq: number,
): void {
  state.entries = [...entries];
  state.entryIds = new Set(entries.map((entry, index) => entryIdOf(entry, `entry-${index + 1}`)));
  state.lastSeq = lastSeq;
}
