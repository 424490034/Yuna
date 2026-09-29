/**
 * compactCommandCore — /compact 命令判定与压缩后持久化重写纯核心
 * 零运行时依赖：供 chatRpc（命令拦截 + 轮内持久化）与单测共享。
 */

/**
 * 判定文本是否为 /compact 命令：
 * 仅允许「/compact」或其后跟随空白，防误匹配 /compaction、/compact-x 等派生词
 */
export function isCompactCommandText(text: string): boolean {
  return /^\/compact$/.test(text.trim());
}

/** 压缩提示元数据（持久化到摘要消息 meta；渲染层据此渲染系统提示卡，不参与用户轮次语义） */
export interface CompactionNoticeMeta {
  /**
   * 压缩来源：summary=LLM 摘要替换 / fallback=丢弃最旧的标记兜底 / budget=预算裁剪落库
   * budget 级别表示压缩区间的工具结果正文被裁为占位（原文不可恢复），非消息条数替换
   */
  level: 'summary' | 'fallback' | 'budget';
  /** 被压缩（替换为摘要）的消息条数 */
  compressedCount: number;
  /** 保留原文的最近消息条数 */
  keptCount: number;
  /** 估算释放的 token 数（展示用） */
  freedTokens?: number;
  /** 压缩发生时间戳（毫秒） */
  at: number;
}

/** 压缩摘要消息（持久化重写注入的首条消息；role 恒为 user，id 沿用 assistant 前缀约定） */
export interface CompactionSummaryMessage {
  id: string;
  role: 'user';
  content: string;
  /** 压缩提示元数据（渲染层识别系统提示卡） */
  meta?: { compaction: CompactionNoticeMeta };
}

/**
 * 判定 retainedFrom 是否满足持久化重写前置：
 * 必须大于 0（至少压缩掉一条）且小于历史长度（保留尾部非空）
 */
export function isRetainedFromValid(retainedFrom: number, historyLength: number): boolean {
  return retainedFrom > 0 && retainedFrom < historyLength;
}

/** 构建压缩摘要首条消息（id 复用落库消息 id 体系；meta 供渲染层识别系统提示卡） */
export function buildCompactionSummaryMessage(
  summaryText: string,
  createId: (role: 'user' | 'assistant') => string,
  meta?: CompactionNoticeMeta,
): CompactionSummaryMessage {
  return {
    id: createId('assistant'),
    role: 'user',
    content: summaryText,
    ...(meta ? { meta: { compaction: meta } } : {}),
  };
}

/**
 * 压缩后持久化重写（纯函数）：返回 [摘要消息, ...保留尾部]；
 * retainedFrom 非法（≤0 或 ≥ 历史长度）时返回 null，调用方按无操作处理
 */
export function rewriteCompactedHistory<T extends { id: string; role: 'user' | 'assistant'; content: string }>(
  prev: readonly T[],
  retainedFrom: number,
  summaryText: string,
  createId: (role: 'user' | 'assistant') => string,
  meta?: CompactionNoticeMeta,
): Array<T | CompactionSummaryMessage> | null {
  if (!isRetainedFromValid(retainedFrom, prev.length)) {
    return null;
  }
  return [buildCompactionSummaryMessage(summaryText, createId, meta), ...prev.slice(retainedFrom)];
}
