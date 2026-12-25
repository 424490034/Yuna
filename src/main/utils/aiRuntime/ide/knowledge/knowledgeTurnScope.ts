/**
 * knowledgeTurnScope — 本轮显式选择的知识库/文档范围登记
 *
 * runIdeChatTurn 装配前登记本轮 @ 选择，knowledge 工具执行时按 threadId 取回；
 * 仅本轮有效，不落库，不改变持久挂载配置。
 */

// info 单轮知识库范围
export interface KnowledgeTurnScope {
  /** 本轮显式选择的知识库 ID */
  explicitBaseIds: number[];
  /** 本轮显式选择的知识项 ID */
  explicitItemIds: string[];
}

// info 进程内线程级范围表（线程数量有限）
const scopes = new Map<string, KnowledgeTurnScope>();

// info 范围表安全上限（超出时清理最早条目）
const MAX_SCOPE_THREADS = 500;

/**
 * 登记线程的本轮显式知识库范围
 * @param threadId 线程 ID
 * @param scope 本轮范围
 */
export function setKnowledgeTurnScope(threadId: string, scope: Partial<KnowledgeTurnScope>): void {
  if (!threadId) {
    return;
  }
  // info 超上限时清理最早登记项，防止无界增长
  if (scopes.size >= MAX_SCOPE_THREADS && !scopes.has(threadId)) {
    const firstKey = scopes.keys().next().value;
    if (typeof firstKey === 'string') {
      scopes.delete(firstKey);
    }
  }
  scopes.set(threadId, {
    explicitBaseIds: [...(scope.explicitBaseIds ?? [])],
    explicitItemIds: [...(scope.explicitItemIds ?? [])],
  });
}

/**
 * 读取线程本轮显式知识库范围（无登记返回空范围）
 * @param threadId 线程 ID
 * @returns 本轮范围
 */
export function getKnowledgeTurnScope(threadId: string): KnowledgeTurnScope {
  const existing = threadId ? scopes.get(threadId) : undefined;
  return existing ?? { explicitBaseIds: [], explicitItemIds: [] };
}

/**
 * 清理线程本轮显式知识库范围
 * @param threadId 线程 ID
 */
export function clearKnowledgeTurnScope(threadId: string): void {
  if (threadId) {
    scopes.delete(threadId);
  }
}
