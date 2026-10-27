/**
 * 分叉折叠判定核心（视图层与构建器共享的唯一语义源）
 *
 * 职责：给定当前消息项序列与 branch_summary 条目，判定折叠后的保留区、
 * 丢弃数与摘要卡参数。锚点定位、空摘要跳过等规则只在此处定义一份，
 * 会话视图层（sessionContextCore）与发送构建器（buildContext）共同引用，
 * 避免两处折叠语义漂移。
 */

/** 分叉折叠条目公共形状（branch_summary 的折叠相关字段） */
export interface BranchFoldEntryLike {
  /** 分叉点条目 id（null 视为从根分叉，丢弃全部） */
  parentId?: string | null;
  /** 分叉摘要正文（trim 后为空则不生成卡片） */
  summary: string;
}

/** 分叉折叠判定结果 */
export interface BranchFoldDecision<T> {
  /** 折叠后保留的消息项（分叉点及其之前；锚点未命中时全保留） */
  kept: T[];
  /** 被摘要替代的消息项数 */
  dropped: number;
  /** 摘要卡参数（空摘要时为 null，不生成卡片） */
  card: { compressedCount: number; keptCount: number } | null;
}

/**
 * 分叉折叠判定（纯函数）
 *
 * 规则（与 2026-10 修复后的零卡片行为一致）：
 * - parentId 命中：保留分叉点及其之前，其后丢弃；
 * - parentId 为 null：从根分叉，全部丢弃；
 * - parentId 未命中：全保留不静默丢弃，非空摘要仍追加卡片；
 * - 摘要 trim 后为空：不生成卡片（编辑重发等空分叉）。
 *
 * @param items 当前消息项序列
 * @param entry 分叉条目（折叠相关字段）
 * @param getEntryId 消息项 → 条目 id 的取值函数
 * @returns 折叠判定结果
 */
export function decideBranchFold<T>(
  items: readonly T[],
  entry: BranchFoldEntryLike,
  getEntryId: (item: T) => string,
): BranchFoldDecision<T> {
  // info 锚点定位：parentId 为空视为从根分叉（不定位）；未命中视为零丢弃
  const anchor = entry.parentId ? items.findIndex((item) => getEntryId(item) === entry.parentId) : -1;
  const kept = anchor >= 0 ? items.slice(0, anchor + 1) : entry.parentId ? [...items] : [];
  const dropped = items.length - kept.length;
  // info 编辑重发等空分叉：摘要 trim 后为空时不生成压缩卡
  const card = entry.summary.trim()
    ? { compressedCount: dropped, keptCount: kept.length }
    : null;
  return { kept, dropped, card };
}
