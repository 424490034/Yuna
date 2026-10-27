// info 会话范围审批记忆（approve-for-session 数据面）
// info 审批决策携带 scope=session 时记录「工具+参数模式」记忆键，
// info 命中后同会话内同类调用免审批；会话结束记忆失效（纯内存，进程重启天然失效）

// info 参数值摘要上限（超长截断，防记忆键膨胀）
const PATTERN_VALUE_LIMIT = 120;

// info 参数对数量上限（超出后截断，防多参工具记忆键无限增长）
const PATTERN_PAIR_LIMIT = 8;

// info 会话记忆表：conversationId → 记忆键集合（键 = toolName::参数模式）
const sessionApprovals = new Map<string, Set<string>>();

// info 截断超长文本（保留可读前缀）
function truncatePatternText(text: string): string {
  return text.length <= PATTERN_VALUE_LIMIT
    ? text
    : `${text.slice(0, PATTERN_VALUE_LIMIT)}…`;
}

// info 生成单值摘要（原始值字符串化并截断；对象/数组稳定序列化）
function summarizePatternValue(value: unknown): string {
  if (typeof value === 'string') {
    return truncatePatternText(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return String(value);
  }
  try {
    return truncatePatternText(JSON.stringify(value) ?? '');
  } catch {
    return '(unserializable)';
  }
}

/**
 * 构造参数模式（键名排序 + 原始值摘要；非法入参回退空模式）。
 * 同参同模式、异参异模式，保证会话记忆只放行同类操作。
 */
export function buildApprovalParamPattern(args: unknown): string {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return '';
  }
  const pairs = Object.entries(args as Record<string, unknown>)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, PATTERN_PAIR_LIMIT)
    .map(([key, value]) => `${key}=${summarizePatternValue(value)}`);
  return pairs.join('&');
}

// info 构造会话记忆键（工具名 + 参数模式；空工具名返回空串）
export function buildApprovalMemoryKey(toolName: string, args: unknown): string {
  const name = toolName?.trim() ?? '';
  if (!name) {
    return '';
  }
  return `${name}::${buildApprovalParamPattern(args)}`;
}

// info 记录会话范围审批（同会话同键后续免审批；空会话/键忽略）
export function markApprovalKeyForSession(conversationId: string, memoryKey: string): void {
  const id = conversationId?.trim() ?? '';
  if (!id || !memoryKey) {
    return;
  }
  let keys = sessionApprovals.get(id);
  if (!keys) {
    keys = new Set<string>();
    sessionApprovals.set(id, keys);
  }
  keys.add(memoryKey);
}

// info 记录会话范围审批（工具名 + 入参便捷形态）
export function markApprovalForSession(
  conversationId: string,
  toolName: string,
  args: unknown,
): void {
  markApprovalKeyForSession(conversationId, buildApprovalMemoryKey(toolName, args));
}

// info 查询会话记忆键是否命中（命中后调用方免审批）
export function hasSessionApprovalKey(conversationId: string, memoryKey: string): boolean {
  return sessionApprovals.get(conversationId)?.has(memoryKey) ?? false;
}

// info 查询会话范围审批是否命中（工具名 + 入参便捷形态）
export function hasSessionApproval(conversationId: string, toolName: string, args: unknown): boolean {
  return hasSessionApprovalKey(conversationId, buildApprovalMemoryKey(toolName, args));
}

// info 清空指定会话的审批记忆（会话结束/线程删除时调用）
export function clearSessionApprovals(conversationId: string): void {
  sessionApprovals.delete(conversationId);
}

// info 清空全部会话审批记忆（全量清理/测试用）
export function clearAllSessionApprovals(): void {
  sessionApprovals.clear();
}
