/**
 * fork 记忆保留起点核心：从 fork header 的分叉来源与继承边界推导记忆抽取起点。
 *
 * 职责：
 * - 顶层会话（无 forkedFrom）不设边界，保持既有行为；
 * - fork 会话以 inheritedThroughEntryId 为边界，跳过复制自父会话的 transcript；
 * - 旧 fork 缺继承边界、边界失配或数据异常时安全回退为 0，不误删全部轮次。
 */

// info fork 记忆保留推导入参
export interface ForkMemoryRetentionInput {
  // info 分叉来源（缺失=顶层会话，不设边界）
  forkedFrom?: { sessionId: string; entryId: string } | undefined;
  // info 继承前缀最后一条 entry id（fork 复制边界；缺失=旧 fork）
  inheritedThroughEntryId?: string | undefined;
  // info 当前消息视图的 entry id 序列（下标与抽取源一致）
  messageIds: readonly string[];
}

/**
 * 推导 fork 会话的记忆保留起点（抽取源下标）。
 * 返回 0 表示不裁剪（顶层会话/旧 fork/边界失配）；返回 N 表示仅保留下标 N 及之后的轮次。
 *
 * @param input 分叉来源、继承边界与消息 id 序列
 * @returns 保留起点下标（已按消息数收敛）
 */
export function deriveForkMemoryRetentionStart(
  input: ForkMemoryRetentionInput,
): number {
  // info 顶层会话无 forkedFrom：不设边界，行为不变
  if (!input.forkedFrom) {
    return 0;
  }
  const boundaryId =
    typeof input.inheritedThroughEntryId === 'string'
      ? input.inheritedThroughEntryId.trim()
      : '';
  // info 旧 fork 缺继承边界：安全回退，不裁剪父 transcript
  if (!boundaryId) {
    return 0;
  }
  const index = input.messageIds.indexOf(boundaryId);
  // info 边界 entry 不在当前消息视图（已折叠/损坏）：安全回退，避免误删全部
  if (index < 0) {
    return 0;
  }
  // info 边界之后即保留轮次；边界为末条时返回消息数（无后置轮次）
  return Math.min(index + 1, input.messageIds.length);
}
