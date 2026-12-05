/**
 * 钩子共享事件纯逻辑
 *
 * 口径：
 * - 上下文消息链只保留合法消息，非法消息丢弃并告警，合法顺序不变；
 * - 工具结果补丁按 content/details 字段合并；
 * - isError 失败态粘滞，后置补丁不得把失败改回成功。
 */

/** 上下文消息告警回调 */
export type HookContextWarn = (message: string, data?: Record<string, unknown>) => void;

/** 合法上下文消息角色 */
const HOOK_CONTEXT_MESSAGE_ROLES: ReadonlySet<string> = new Set([
  'system',
  'user',
  'assistant',
  'tool',
]);

/** 钩子上下文消息（处理链透传的最小形状） */
export interface HookContextMessage {
  /** 消息角色 */
  role: string;
  /** 消息内容 */
  content: unknown;
  /** 其余透传字段 */
  [key: string]: unknown;
}

/** 工具结果补丁（后置钩子可改写的字段） */
export interface ToolResultPatch {
  /** 替换后的内容 */
  content?: unknown;
  /** 合并后的详情 */
  details?: unknown;
  /** 是否失败 */
  isError?: boolean;
}

/** 判断是否为普通对象 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 解析上下文消息非法原因，合法时返回 null */
function resolveMalformedContextReason(message: unknown): string | null {
  if (!isPlainObject(message)) {
    return '消息不是对象';
  }
  const role = message.role;
  if (typeof role !== 'string' || !HOOK_CONTEXT_MESSAGE_ROLES.has(role)) {
    return '角色非法';
  }
  const content = message.content;
  if (content === undefined || content === null) {
    return '内容缺失';
  }
  if (typeof content === 'string') {
    return content.trim() ? null : '内容为空';
  }
  if (Array.isArray(content)) {
    return content.length > 0 ? null : '内容为空数组';
  }
  return null;
}

/**
 * 丢弃非法上下文消息并告警，合法消息保持原有顺序
 *
 * @param messages 待清洗的上下文消息
 * @param warn 告警回调
 * @returns 合法上下文消息
 */
export function dropMalformedContextMessages(
  messages: readonly unknown[],
  warn?: HookContextWarn,
): HookContextMessage[] {
  const kept: HookContextMessage[] = [];
  messages.forEach((message, index) => {
    const reason = resolveMalformedContextReason(message);
    if (reason) {
      warn?.('hook 上下文消息非法，已丢弃', { index, reason });
      return;
    }
    kept.push(message as HookContextMessage);
  });
  return kept;
}

/** 判断补丁是否携带有效字段 */
function hasToolResultPatch(patch: ToolResultPatch): boolean {
  return (
    patch.content !== undefined ||
    patch.details !== undefined ||
    patch.isError !== undefined
  );
}

/** 合并详情：双方均为对象时浅合并，否则以后者为准 */
function mergeToolResultDetails(current: unknown, patch: unknown): unknown {
  return isPlainObject(current) && isPlainObject(patch)
    ? { ...current, ...patch }
    : patch;
}

/**
 * 合并工具结果补丁
 *
 * - content：定义即合并（对象浅合并，其余写入 content 字段）；
 * - details：对象浅合并，其余直接覆盖；
 * - isError：失败态粘滞，false 不得覆盖 true。
 *
 * @param result 原始工具结果
 * @param patches 单条或多条后置补丁
 * @returns 合并后的工具结果
 */
export function mergeToolResultPatches(
  result: unknown,
  patches: ToolResultPatch | readonly ToolResultPatch[],
): unknown {
  const list: readonly ToolResultPatch[] = Array.isArray(patches)
    ? patches
    : [patches as ToolResultPatch];
  const active = list.filter(hasToolResultPatch);
  if (active.length === 0) {
    return result;
  }
  if (!isPlainObject(result)) {
    // info 原始结果为字符串/原始值时仅 content 可落地，其余字段无附着位置
    let next: unknown = result;
    for (const patch of active) {
      if (patch.content !== undefined) {
        next = patch.content;
      }
    }
    return next;
  }
  const merged: Record<string, unknown> = { ...result };
  let isError = result.isError === true;
  let hasErrorField = typeof result.isError === 'boolean';
  for (const patch of active) {
    if (patch.content !== undefined) {
      if (isPlainObject(patch.content)) {
        Object.assign(merged, patch.content);
      } else {
        merged.content = patch.content;
      }
    }
    if (patch.details !== undefined) {
      merged.details = mergeToolResultDetails(merged.details, patch.details);
    }
    if (typeof patch.isError === 'boolean') {
      hasErrorField = true;
      isError = isError || patch.isError;
    }
    if (merged.isError === true) {
      hasErrorField = true;
      isError = true;
    }
  }
  if (isError) {
    merged.isError = true;
  } else if (hasErrorField) {
    merged.isError = false;
  }
  return merged;
}
