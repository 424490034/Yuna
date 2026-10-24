/**
 * 线程上下文归因快照
 *
 * 口径：
 * - 轮内装配时记录六类来源（system/tools/rules/memory/history/steer）的 token 估算；
 * - 记录值与计量条 usedTokens 同源（同一 history、同一 tokenizer 上下文）；
 * - `/context` 命令读取快照生成占用分解，避免事后二次估算口径分叉。
 */
import {
  computeContextBreakdown,
  type ContextBreakdown,
} from './contextReportCore';

/** 六类来源用量 */
export interface ThreadContextAttribution {
  /** 系统提示 */
  system: number;
  /** 工具定义 */
  tools: number;
  /** 规则/技能/索引等稳定注入 */
  rules: number;
  /** 记忆与轮次上下文 */
  memory: number;
  /** 会话历史 */
  history: number;
  /** 流式纠偏注入 */
  steer: number;
}

/** 快照 */
export interface ThreadContextSnapshot {
  /** 六类来源 */
  parts: ThreadContextAttribution;
  /** 计量条同源 usedTokens */
  usedTokens: number;
  /** 上下文窗口 */
  contextWindow: number;
  /** 自动压缩缓冲 */
  bufferTokens: number;
  /** 记录时间 */
  at: number;
}

/** 线程快照表 */
const snapshots = new Map<string, ThreadContextSnapshot>();

/** 类别展示名 */
const CATEGORY_LABELS: ReadonlyArray<{ key: keyof ThreadContextAttribution; label: string }> = [
  { key: 'system', label: 'System' },
  { key: 'tools', label: 'Tools' },
  { key: 'rules', label: 'Rules' },
  { key: 'memory', label: 'Memory' },
  { key: 'history', label: 'History' },
  { key: 'steer', label: 'Steer' },
];

/**
 * 记录线程上下文快照
 *
 * @param threadId 线程 id
 * @param snapshot 快照（不含时间）
 */
export function recordThreadContextSnapshot(
  threadId: string,
  snapshot: Omit<ThreadContextSnapshot, 'at'>,
): void {
  snapshots.set(threadId, { ...snapshot, at: Date.now() });
}

/** 追加 steer 用量（轮内注入发生时累加） */
export function addThreadContextSteerTokens(threadId: string, tokens: number): void {
  const current = snapshots.get(threadId);
  if (!current || tokens <= 0) {
    return;
  }
  snapshots.set(threadId, {
    ...current,
    parts: { ...current.parts, steer: current.parts.steer + tokens },
    usedTokens: current.usedTokens + tokens,
  });
}

/** 读取线程快照 */
export function readThreadContextSnapshot(threadId: string): ThreadContextSnapshot | undefined {
  return snapshots.get(threadId);
}

/** 清理线程快照 */
export function clearThreadContextSnapshot(threadId: string): void {
  snapshots.delete(threadId);
}

/**
 * 由快照生成占用分解
 *
 * @param threadId 线程 id
 * @returns 占用分解；无快照返回 null
 */
export function buildThreadContextBreakdown(threadId: string): ContextBreakdown | null {
  const snapshot = snapshots.get(threadId);
  if (!snapshot) {
    return null;
  }
  return computeContextBreakdown({
    contextWindow: snapshot.contextWindow,
    usedTokens: snapshot.usedTokens,
    categories: CATEGORY_LABELS.map(({ key, label }) => ({
      label,
      tokens: Math.max(0, snapshot.parts[key]),
    })),
    autoCompactBufferTokens: snapshot.bufferTokens,
  });
}
