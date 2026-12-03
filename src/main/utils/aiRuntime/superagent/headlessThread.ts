// info Super-agent 无头线程登记：orchestrator / worker 的逻辑线程键映射到真实会话线程
// info 聊天层的 chat:send 要求线程已在会话快照内，未登记会被自动升级路径判为 thread-not-found
// info 故首次派发前先经 threads:create 建真实线程并把映射缓存到本进程

/** 逻辑线程键 → 真实会话线程 id */
const threadIds = new Map<string, string>();

/**
 * 确保某逻辑线程键已对应一个真实会话线程。
 * @param logicalKey 逻辑线程键（如 superagent-orchestrator）
 * @param yunaWinId 调用窗口 id（无窗口场景传逻辑键）
 * @param scopeRoot 显式作用域根（传值时线程绑定该目录，工具集按该根装配）
 * @returns 真实线程 id；创建失败返回 undefined
 */
export async function ensureHeadlessThread(
  logicalKey: string,
  yunaWinId: string,
  scopeRoot?: string,
): Promise<string | undefined> {
  const existing = threadIds.get(logicalKey);
  if (existing) {
    return existing;
  }
  try {
    const { runChatRpcAction } = await import('../../nodeServer/server/ideAsync/chatRpc');
    // info 显式作用域根走 createScoped：线程工作区即工单目录，工作工具按该根注册
    const response = scopeRoot
      ? await runChatRpcAction('threads:createScoped', [scopeRoot], yunaWinId)
      : await runChatRpcAction('threads:create', [], yunaWinId);
    const threadId = response && typeof response === 'object' && 'id' in response
      ? String((response as { id?: unknown }).id ?? '')
      : '';
    if (!response?.ok || !threadId) {
      return undefined;
    }
    threadIds.set(logicalKey, threadId);
    return threadId;
  } catch {
    return undefined;
  }
}

/**
 * 查询某逻辑线程键当前登记的真实会话线程 id（只读，不创建）。
 * @param logicalKey 逻辑线程键
 * @returns 真实线程 id；未登记过返回 undefined
 */
export function peekHeadlessThread(logicalKey: string): string | undefined {
  return threadIds.get(logicalKey);
}

/**
 * 丢弃某逻辑线程键的映射（线程被删除或需重建时）。
 * @param logicalKey 逻辑线程键
 */
export function forgetHeadlessThread(logicalKey: string): void {
  threadIds.delete(logicalKey);
}
