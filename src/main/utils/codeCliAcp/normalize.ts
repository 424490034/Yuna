// info ACP sessionUpdate 规范化：SDK 解析后的原始 params → NormalizedAcpUpdate 统一事件
// info 未知变体一律透传 agent_specific（不吞真错误）；usage 兼容简/富两种 wire 形状

import type {
  AcpPlanEntry,
  AcpCommandDef,
  AcpConfigOption,
  AcpToolCallContent,
  AcpUsageReport,
  NormalizedAcpUpdate,
} from '../../../shared/types/codeCliAcp';

// info 从 content 块数组映射工具内容（text/diff/terminal，terminal 走独立信号由调用方分派）
function mapToolContent(raw: unknown): AcpToolCallContent[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const mapped: AcpToolCallContent[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const c = item as { type?: string; text?: string; content?: string; path?: string; oldText?: string; newText?: string };
    if (c.type === 'content' && typeof c.content === 'string') {
      mapped.push({ type: 'content', text: c.content });
    } else if (c.type === 'diff' && typeof c.path === 'string') {
      mapped.push({ type: 'diff', path: c.path, oldText: c.oldText, newText: c.newText });
    }
  }
  return mapped.length > 0 ? mapped : undefined;
}

// info 提取 terminal 输出文本（content 块 type=terminal）
function extractTerminalChunk(raw: unknown): string | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  for (const item of raw) {
    if (typeof item === 'object' && item !== null) {
      const c = item as { type?: string; terminal?: unknown };
      if (c.type === 'terminal' && typeof c.terminal === 'string') {
        return c.terminal;
      }
    }
  }
  return null;
}

// info 提取文本（text 块的 text 字段）
function extractText(raw: unknown): string {
  if (typeof raw === 'object' && raw !== null) {
    const c = raw as { type?: string; text?: unknown };
    if (typeof c.text === 'string') {
      return c.text;
    }
  }
  return '';
}

// info 读取非负有限数值
function readUsageNumber(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : undefined;
}

// info 读取累计成本（金额与币种同时合法才保留）
function readUsageCost(raw: unknown): AcpUsageReport['cost'] {
  if (typeof raw !== 'object' || raw === null) {
    return undefined;
  }
  const cost = raw as { amount?: unknown; currency?: unknown };
  const amount = readUsageNumber(cost.amount);
  const currency =
    typeof cost.currency === 'string' && cost.currency.trim()
      ? cost.currency.trim().toUpperCase()
      : undefined;
  return amount !== undefined && currency ? { amount, currency } : undefined;
}

// info 映射 usage：兼容 {used,size} 简形状与 {inputTokens,outputTokens,totalTokens,size} 富形状
function mapUsage(raw: Record<string, unknown>): AcpUsageReport | undefined {
  const used = readUsageNumber(raw.used) ?? readUsageNumber(raw.totalTokens);
  const total = readUsageNumber(raw.size) ?? readUsageNumber(raw.total);
  const inputTokens = readUsageNumber(raw.inputTokens);
  const outputTokens = readUsageNumber(raw.outputTokens);
  const cacheReadTokens = readUsageNumber(raw.cacheReadTokens) ?? readUsageNumber(raw.cachedReadTokens);
  const cacheWriteTokens = readUsageNumber(raw.cacheWriteTokens) ?? readUsageNumber(raw.cachedWriteTokens);
  const totalTokens = readUsageNumber(raw.totalTokens);
  const cost = readUsageCost(raw.cost);
  if (
    used === undefined &&
    total === undefined &&
    inputTokens === undefined &&
    outputTokens === undefined &&
    cacheReadTokens === undefined &&
    cacheWriteTokens === undefined &&
    totalTokens === undefined &&
    cost === undefined
  ) {
    return undefined;
  }
  return {
    ...(used !== undefined ? { used } : {}),
    ...(total !== undefined ? { total } : {}),
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(cacheReadTokens !== undefined ? { cacheReadTokens } : {}),
    ...(cacheWriteTokens !== undefined ? { cacheWriteTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(cost ? { cost } : {}),
  };
}

/**
 * 规范化 session/update 的 params：按 update.sessionUpdate 字符串分派（防 SDK 封闭枚举差异），
 * 未知变体透传 agent_specific
 */
export function normalizeSessionUpdate(params: unknown): NormalizedAcpUpdate {
  if (typeof params !== 'object' || params === null) {
    return { kind: 'agent_specific', raw: params };
  }
  const p = params as Record<string, unknown>;
  const update = p.update;
  if (typeof update !== 'object' || update === null) {
    return { kind: 'agent_specific', raw: params };
  }
  const u = update as Record<string, unknown>;
  const variant = typeof u.sessionUpdate === 'string' ? u.sessionUpdate : '';

  switch (variant) {
    // info 正文增量
    case 'agent_message_chunk':
      return { kind: 'message_delta', text: extractText(u.content) };
    // info 思考增量
    case 'agent_thought_chunk':
      return { kind: 'thinking_delta', text: extractText(u.content) };
    // info 工具调用新建（kind 为 ACP 保留字，重命名 toolKind）
    case 'tool_call': {
      const terminal = extractTerminalChunk(u.content);
      if (terminal !== null) {
        return { kind: 'terminal_output', toolCallId: String(u.toolCallId ?? ''), chunk: terminal };
      }
      return {
        kind: 'tool_call',
        toolCallId: String(u.toolCallId ?? ''),
        title: typeof u.title === 'string' ? u.title : '',
        toolKind: typeof u.kind === 'string' ? u.kind : 'other',
        status: typeof u.status === 'string' ? u.status : 'pending',
        content: mapToolContent(u.content),
        rawInput: u.rawInput,
        rawOutput: u.rawOutput ?? u.raw_output,
      };
    }
    // info 工具调用更新
    case 'tool_call_update': {
      const terminal = extractTerminalChunk(u.content);
      if (terminal !== null) {
        return { kind: 'terminal_output', toolCallId: String(u.toolCallId ?? ''), chunk: terminal };
      }
      return {
        kind: 'tool_call_update',
        toolCallId: String(u.toolCallId ?? ''),
        status: typeof u.status === 'string' ? u.status : undefined,
        content: mapToolContent(u.content),
        rawOutput: u.rawOutput ?? u.raw_output,
      };
    }
    // info plan 清单
    case 'plan':
      return { kind: 'plan_update', entries: (Array.isArray(u.entries) ? u.entries : []) as AcpPlanEntry[] };
    // info 可用命令
    case 'available_commands_update':
      return {
        kind: 'available_commands_update',
        commands: (Array.isArray(u.commands) ? u.commands : []) as AcpCommandDef[],
      };
    // info 配置项全量同步（T29 实测：CLI 接受 set_config_option 后推送，携带全量 configOptions + currentValue）
    case 'config_option_update':
      return {
        kind: 'config_options_sync',
        options: (Array.isArray(u.configOptions) ? u.configOptions : []) as AcpConfigOption[],
      };
    // info 模式/模型/用量统一折叠为 config_sync
    case 'current_mode_update':
      return { kind: 'config_sync', mode: typeof u.currentModeId === 'string' ? u.currentModeId : undefined };
    case 'model_update':
      return { kind: 'config_sync', model: typeof u.currentModelId === 'string' ? u.currentModelId : undefined };
    case 'usage_update': {
      const usage = mapUsage(u);
      return usage ? { kind: 'config_sync', usage } : { kind: 'agent_specific', raw: params };
    }
    // info 未知变体透传
    default:
      return { kind: 'agent_specific', raw: update };
  }
}
