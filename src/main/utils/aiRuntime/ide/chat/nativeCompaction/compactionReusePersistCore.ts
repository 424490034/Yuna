/**
 * 压缩复用快照持久化核心
 *
 * 口径：preserve（原生压缩成功产物）与中止续压缩锚点随线程快照落库；
 * 复用门禁 = 前缀指纹 + 压缩模型 + 工具集修订三者一致，任一漂移即失效清理；
 * 快照体积有界（每线程各至多一条，仅复用必需数据，不转存历史）。
 */
import { createHash } from 'node:crypto';

/** 压缩用量（provider 报告） */
export interface CompactionUsage {
  /** 输入 token */
  inputTokens?: number;
  /** 输出 token */
  outputTokens?: number;
}

/** 压缩复用 preserve 条目（持久化形状：复用缓存载荷 + 门禁字段） */
export interface CompactionPreserveEntry {
  /** 前缀指纹（与进程内复用缓存键同口径） */
  cacheKey: string;
  /** 压缩摘要 */
  summary: string;
  /** 签名块（可回放） */
  signature?: string;
  /** 用量 */
  usage?: CompactionUsage;
  /** 产出模型（门禁：跨模型签名失效） */
  modelId: string;
  /** 工具集修订（门禁：修订漂移即失效） */
  toolsRevision: string;
  /** 落库时间 */
  at: number;
}

/** 压缩中止快照（续压缩锚点；同线程同模型同指纹可续接，消费后清理） */
export interface CompactionAbortSnapshotEntry {
  /** 前缀指纹（重启后同指纹续接压缩，幂等键延续避免从零重压） */
  cacheKey: string;
  /** 压缩模型（门禁） */
  modelId: string;
  /** 工具集修订（门禁） */
  toolsRevision: string;
  /** 中止时间 */
  at: number;
}

/** 线程级压缩复用快照（线程快照相邻字段持久化形状） */
export interface ThreadCompactionReuseState {
  /** 最近一次原生压缩成功的 preserve 数据 */
  preserve?: CompactionPreserveEntry;
  /** 最近一次中止的续压缩锚点 */
  abort?: CompactionAbortSnapshotEntry;
}

/** 压缩复用快照回写补丁（存储层按此合并落库） */
export interface CompactionReusePatch {
  /** 写入/刷新 preserve */
  preserve?: CompactionPreserveEntry;
  /** 写入/刷新中止快照 */
  abort?: CompactionAbortSnapshotEntry;
  /** 失效清理 preserve */
  clearPreserve?: boolean;
  /** 清理中止快照（成功消费或过期） */
  clearAbort?: boolean;
}

/** 复用门禁输入（指纹 + 模型 + 工具集修订） */
export interface CompactionReuseGuard {
  /** 当前前缀指纹 */
  cacheKey: string;
  /** 当前压缩模型 */
  modelId: string;
  /** 当前工具集修订 */
  toolsRevision: string;
}

/** 压缩复用快照运行时接线（服务层与存储层之间的恢复/回写通道） */
export interface CompactionReuseRuntime {
  /** 存储层快照恢复数据（重启前状态） */
  restore?: ThreadCompactionReuseState;
  /** 快照回写通道（落库/失效清理） */
  emit?: (patch: CompactionReusePatch) => void;
}

/** 计算工具集修订指纹（@param tools 归一化工具序列；同序同内容同修订，固定长度十六进制） */
export function buildCompactionToolsRevision(tools: readonly unknown[]): string {
  return createHash('sha256').update(JSON.stringify(tools)).digest('hex').slice(0, 16);
}

/**
 * 判定 preserve 条目是否可复用（指纹/模型/工具集修订全一致）
 *
 * @param entry 持久化 preserve 条目
 * @param guard 当前门禁
 * @returns 全一致为 true
 */
export function isCompactionPreserveReusable(
  entry: CompactionPreserveEntry | undefined,
  guard: CompactionReuseGuard,
): boolean {
  return (
    !!entry &&
    entry.cacheKey === guard.cacheKey &&
    entry.modelId === guard.modelId &&
    entry.toolsRevision === guard.toolsRevision
  );
}

/**
 * 判定中止快照是否可续压缩（线程同口径性由存储层按线程键保证）
 *
 * @param entry 持久化中止快照
 * @param guard 当前门禁（指纹/模型/工具集修订）
 * @returns 全一致为 true
 */
export function isCompactionAbortResumable(
  entry: CompactionAbortSnapshotEntry | undefined,
  guard: CompactionReuseGuard,
): boolean {
  return (
    !!entry &&
    entry.cacheKey === guard.cacheKey &&
    entry.modelId === guard.modelId &&
    entry.toolsRevision === guard.toolsRevision
  );
}

/** 规范化用量（非法形状丢弃） */
function normalizeUsage(raw: unknown): CompactionUsage | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const record = raw as Record<string, unknown>;
  const inputTokens = typeof record.inputTokens === 'number' ? record.inputTokens : undefined;
  const outputTokens = typeof record.outputTokens === 'number' ? record.outputTokens : undefined;
  if (inputTokens === undefined && outputTokens === undefined) {
    return undefined;
  }
  return {
    ...(inputTokens === undefined ? {} : { inputTokens }),
    ...(outputTokens === undefined ? {} : { outputTokens }),
  };
}

/** 非空字符串判定（规范化收敛用） */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/** 规范化 preserve 条目（缺关键字段丢弃） */
function normalizePreserveEntry(raw: unknown): CompactionPreserveEntry | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const record = raw as Record<string, unknown>;
  if (
    !isNonEmptyString(record.cacheKey) ||
    !isNonEmptyString(record.summary) ||
    !isNonEmptyString(record.modelId) ||
    !isNonEmptyString(record.toolsRevision) ||
    typeof record.at !== 'number'
  ) {
    return undefined;
  }
  const usage = normalizeUsage(record.usage);
  return {
    cacheKey: record.cacheKey,
    summary: record.summary,
    ...(isNonEmptyString(record.signature) ? { signature: record.signature } : {}),
    ...(usage ? { usage } : {}),
    modelId: record.modelId,
    toolsRevision: record.toolsRevision,
    at: record.at,
  };
}

/** 规范化中止快照条目（缺关键字段丢弃） */
function normalizeAbortEntry(raw: unknown): CompactionAbortSnapshotEntry | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const record = raw as Record<string, unknown>;
  if (
    !isNonEmptyString(record.cacheKey) ||
    !isNonEmptyString(record.modelId) ||
    !isNonEmptyString(record.toolsRevision) ||
    typeof record.at !== 'number'
  ) {
    return undefined;
  }
  return {
    cacheKey: record.cacheKey,
    modelId: record.modelId,
    toolsRevision: record.toolsRevision,
    at: record.at,
  };
}

/**
 * 规范化线程复用快照（持久化读取防脏数据）
 *
 * @param raw 任意持久化原始值
 * @returns 规范化快照（无有效条目为空对象）
 */
export function normalizeThreadCompactionReuseState(raw: unknown): ThreadCompactionReuseState {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const record = raw as Record<string, unknown>;
  const preserve = normalizePreserveEntry(record.preserve);
  const abort = normalizeAbortEntry(record.abort);
  return {
    ...(preserve ? { preserve } : {}),
    ...(abort ? { abort } : {}),
  };
}

/**
 * 规范化线程复用快照映射（快照装载防脏数据；空态键不保留）
 *
 * @param raw 任意持久化原始映射
 * @returns 规范化映射
 */
export function normalizeCompactionReuseStateMap(
  raw: unknown,
): Record<string, ThreadCompactionReuseState> {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const out: Record<string, ThreadCompactionReuseState> = {};
  for (const [threadId, value] of Object.entries(raw as Record<string, unknown>)) {
    const state = normalizeThreadCompactionReuseState(value);
    if (state.preserve || state.abort) {
      out[threadId] = state;
    }
  }
  return out;
}

/**
 * 合并回写补丁（纯函数；不改入参）
 *
 * @param state 当前线程快照态（可缺失）
 * @param patch 回写补丁（写入与清理可组合，清理优先）
 * @returns 合并后的快照态（空态为空对象）
 */
export function applyCompactionReusePatch(
  state: ThreadCompactionReuseState | undefined,
  patch: CompactionReusePatch,
): ThreadCompactionReuseState {
  const base: ThreadCompactionReuseState = {
    ...(state?.preserve ? { preserve: state.preserve } : {}),
    ...(state?.abort ? { abort: state.abort } : {}),
  };
  if (patch.preserve) {
    base.preserve = patch.preserve;
  }
  if (patch.abort) {
    base.abort = patch.abort;
  }
  if (patch.clearPreserve) {
    delete base.preserve;
  }
  if (patch.clearAbort) {
    delete base.abort;
  }
  return base;
}
