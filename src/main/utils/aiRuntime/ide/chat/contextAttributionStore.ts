/**
 * 线程上下文归因快照
 *
 * 口径：
 * - 轮内装配时记录六类来源（system/tools/rules/memory/history/steer）的 token 估算；
 * - 记录值与计量条 usedTokens 同口径（同一 history、同一 tokenizer 上下文）；
 * - `/context` 命令读取快照生成占用分解，避免事后二次估算口径分叉；
 * - 分解以 usage 锚定 usedTokens 为权威总量，六类目按本地估算占比分摊，Σ类目恒等于总量。 */
import {
  allocateContextCategories,
  buildContextSourceReport,
  computeContextBreakdown,
  isContextBreakdownDriftOverThreshold,
  type ContextBreakdown,
  type ContextPromptSourceInput,
  type ContextPromptSourceReport,
} from './contextReportCore';
import { aiLogger } from '../../../logger';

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
  /** 计量条同口径 usedTokens */
  usedTokens: number;
  /** 上下文窗口 */
  contextWindow: number;
  /** 自动压缩缓冲 */
  bufferTokens: number;
  /** 待注入 steer 初始估算（内部记账；注入时吸收防双算） */
  pendingSteerTokens?: number;
  /** 提示词来源分类明细（段/指令文件/技能/工具），缺省时 /context 只展示占用分解 */
  promptSources?: ContextPromptSourceInput;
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
  // info 新轮快照重置待注入初始估算：跨轮残留的入队占位不得泄漏到新轮归因
  snapshots.set(threadId, { ...snapshot, pendingSteerTokens: 0, at: Date.now() });
}

/**
 * 标记 steer 入队初始估算（入队即给出初始占用，注入前 /context 可见非零 steer）
 *
 * 初始估算只进 parts.steer 展示位，不改 usedTokens（计量条仍以 usage 锚定为准）；
 * 注入时经 addThreadContextSteerTokens 吸收，不双算。
 *
 * @param threadId 线程 id
 * @param tokens 初始估算（估算门面同口径产出）
 */
export function markThreadContextSteerPending(threadId: string, tokens: number): void {
  const current = snapshots.get(threadId);
  if (!current || tokens <= 0) {
    return;
  }
  snapshots.set(threadId, {
    ...current,
    parts: { ...current.parts, steer: current.parts.steer + tokens },
    pendingSteerTokens: (current.pendingSteerTokens ?? 0) + tokens,
  });
}

/**
 * 追加 steer 注入实际用量（轮内注入发生时累加）
 *
 * 入队期初始估算被本次实际估算吸收：同文本同门面时增量对冲为零，不双算。
 */
export function addThreadContextSteerTokens(threadId: string, tokens: number): void {
  const current = snapshots.get(threadId);
  if (!current || tokens <= 0) {
    return;
  }
  const pending = Math.max(0, current.pendingSteerTokens ?? 0);
  const absorbed = Math.min(pending, tokens);
  snapshots.set(threadId, {
    ...current,
    parts: { ...current.parts, steer: Math.max(0, current.parts.steer - absorbed + tokens) },
    usedTokens: current.usedTokens + tokens,
    pendingSteerTokens: pending - absorbed,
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
 * 由快照生成提示词来源分类报告
 *
 * 纯函数消费轮内记录的段与来源，按类别展示并标注 system 位置；
 * 同一来源只归属一个类别，未归因来源保留在系统主体计费。
 *
 * @param threadId 线程 id
 * @returns 来源报告；无快照或无来源明细返回 null
 */
export function buildThreadContextSourceReport(threadId: string): ContextPromptSourceReport | null {
  const snapshot = snapshots.get(threadId);
  if (!snapshot?.promptSources) {
    return null;
  }
  return buildContextSourceReport(snapshot.promptSources);
}

/**
 * 由快照生成占用分解
 *
 * 口径：以 usage 锚定 usedTokens 为权威总量，六类目按本地估算占比分摊，
 * 保证展示层 Σ类目 == usedTokens；本地合计与总量偏差超阈值时告警防口径漂移。
 *
 * @param threadId 线程 id
 * @returns 占用分解；无快照返回 null
 */
export function buildThreadContextBreakdown(threadId: string): ContextBreakdown | null {
  const snapshot = snapshots.get(threadId);
  if (!snapshot) {
    return null;
  }
  const localCategories = CATEGORY_LABELS.map(({ key, label }) => ({
    label,
    tokens: Math.max(0, snapshot.parts[key]),
  }));
  // 一致性校验：本地估算合计与 usage 锚定总量偏差超阈值时告警一条，防未来口径漂移
  const localSum = localCategories.reduce((sum, category) => sum + category.tokens, 0);
  if (isContextBreakdownDriftOverThreshold(localSum, snapshot.usedTokens)) {
    aiLogger.warn(
      `[context-attribution] 分解合计与 usedTokens 偏差超阈值: threadId=${threadId}, localSum=${localSum}, usedTokens=${snapshot.usedTokens}`,
    );
  }
  return computeContextBreakdown({
    contextWindow: snapshot.contextWindow,
    usedTokens: snapshot.usedTokens,
    // 分解口径：以锚定总量为权威，按本地估算占比分摊（余数归最大类目）
    categories: allocateContextCategories({
      total: snapshot.usedTokens,
      categories: localCategories,
    }),
    autoCompactBufferTokens: snapshot.bufferTokens,
  });
}
