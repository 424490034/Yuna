/**
 * Responses 压缩输出项解析与校验
 *
 * 口径：
 * - 流中解析压缩输出项（`compaction` 类型），未知事件不破坏既有流；
 * - 压缩项唯一性校验：恰好 1 个；0 个或多个均判失败回退；
 * - 保留预算校验：保留集 token 不得超过预算；
 * - 尾段原样回放：尾段字节不得归一化。
 */

/** 压缩输出项 */
export interface CompactionOutputItem {
  /** 类型判别 */
  type: 'compaction';
  /** 摘要正文 */
  summary?: string;
  /** 签名块（原样回放） */
  signature?: string;
  /** 保留集 token 数 */
  keptTokens?: number;
  /** 原始载荷 */
  raw: Record<string, unknown>;
}

/** 流解析结论 */
export interface CompactionStreamParseResult {
  /** 解析到的压缩项 */
  items: CompactionOutputItem[];
  /** 未知事件类型（用于可观测，不影响主流程） */
  unknownEvents: string[];
  /** 是否成功解析（压缩项存在即成功） */
  ok: boolean;
}

/**
 * 从流事件序列解析压缩输出项
 *
 * @param events 流事件（每项为已解析对象或原始文本行）
 * @returns 解析结论
 */
export function parseCompactionOutputItems(
  events: readonly (Record<string, unknown> | string)[],
): CompactionStreamParseResult {
  const items: CompactionOutputItem[] = [];
  const unknownEvents: string[] = [];
  for (const event of events) {
    const payload = typeof event === 'string' ? safeParse(event) : event;
    if (!payload) {
      continue;
    }
    const type = typeof payload.type === 'string' ? payload.type : '';
    if (!type) {
      continue;
    }
    // info Responses 流：压缩项嵌在 output_item.done.item 内
    if (type === 'response.output_item.done') {
      const item = payload.item;
      if (item && typeof item === 'object' && (item as { type?: unknown }).type === 'compaction') {
        const record = item as Record<string, unknown>;
        items.push({
          type: 'compaction',
          ...(typeof record.summary === 'string' ? { summary: record.summary } : {}),
          ...(typeof record.signature === 'string' && record.signature
            ? { signature: record.signature }
            : typeof record.encrypted_content === 'string' && record.encrypted_content
              ? { signature: record.encrypted_content }
              : {}),
          ...(typeof record.kept_tokens === 'number' ? { keptTokens: record.kept_tokens } : {}),
          raw: record,
        });
      }
      continue;
    }
    if (type === 'compaction') {
      items.push({
        type: 'compaction',
        ...(typeof payload.summary === 'string' ? { summary: payload.summary } : {}),
        ...(typeof payload.signature === 'string' && payload.signature
          ? { signature: payload.signature }
          : typeof payload.encrypted_content === 'string' && payload.encrypted_content
            ? { signature: payload.encrypted_content }
            : {}),
        ...(typeof payload.kept_tokens === 'number' ? { keptTokens: payload.kept_tokens } : {}),
        raw: payload,
      });
      continue;
    }
    // info 响应完成/错误/增量等常规事件不算未知事件
    if (!isKnownEventType(type)) {
      unknownEvents.push(type);
    }
  }
  return { items, unknownEvents, ok: items.length > 0 };
}

/** 安全解析 JSON（失败返回 null） */
function safeParse(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** 已知常规事件类型（不记为未知） */
const KNOWN_EVENT_TYPES = [
  'response.created',
  'response.in_progress',
  'response.completed',
  'response.failed',
  'response.output_item.added',
  'response.output_item.done',
  'response.output_text.delta',
  'response.output_text.done',
  'response.reasoning.delta',
  'response.reasoning.done',
  'response.function_call_arguments.delta',
  'response.function_call_arguments.done',
  'error',
];

/**
 * 判定事件类型是否已知
 *
 * @param type 事件类型
 * @returns 是否已知
 */
function isKnownEventType(type: string): boolean {
  return KNOWN_EVENT_TYPES.some((known) => type === known || type.startsWith(`${known}.`));
}

/** 压缩项校验结论 */
export interface CompactionValidationResult {
  /** 是否通过 */
  ok: boolean;
  /** 失败原因码 */
  reason?: 'not-exactly-one' | 'budget-exceeded' | 'missing-signature';
  /** 说明 */
  message: string;
  /** 唯一压缩项（通过时有效） */
  item?: CompactionOutputItem;
}

/**
 * 校验压缩项唯一性与保留预算
 *
 * @param items 解析到的压缩项
 * @param budget 保留集 token 预算（缺省不校验）
 * @param requireSignature 是否要求签名块（默认要求）
 * @returns 校验结论
 */
export function validateCompactionItems(
  items: readonly CompactionOutputItem[],
  budget?: number,
  requireSignature = true,
): CompactionValidationResult {
  if (items.length !== 1) {
    return {
      ok: false,
      reason: 'not-exactly-one',
      message: `压缩项数量为 ${items.length}，要求恰好 1 个`,
    };
  }
  const item = items[0];
  if (requireSignature && !item.signature) {
    return { ok: false, reason: 'missing-signature', message: '压缩项缺少签名块，无法原样回放' };
  }
  if (typeof budget === 'number' && typeof item.keptTokens === 'number' && item.keptTokens > budget) {
    return {
      ok: false,
      reason: 'budget-exceeded',
      message: `保留集 ${item.keptTokens} 超过预算 ${budget}`,
    };
  }
  return { ok: true, message: '压缩项校验通过', item };
}

/**
 * 尾段原样回放（不做任何字符串归一化）
 *
 * @param tail 尾段文本
 * @returns 与入参完全相同的字符串
 */
export function replayTailVerbatim(tail: string): string {
  return tail;
}

/** 远端压缩请求的固定开销（请求帧 + 指令 + 工具定义等） */
export const REMOTE_COMPACTION_REQUEST_OVERHEAD_TOKENS = 256;

/** 远端压缩预算探针结论 */
export interface RemoteCompactionBudgetProbe {
  /** 估算总 token（含固定开销） */
  tokens: number;
  /** 是否在窗口内 */
  fits: boolean;
  /** 文本部分是否在窗口内 */
  textFits: boolean;
}

/**
 * 探测远端压缩请求的输入预算
 *
 * 口径：文本部分用**字节上界**判定（永不低于真实值，避免超限请求），
 * 再叠加固定请求开销；无窗口事实时视为不超限。
 *
 * @param input 探测输入
 * @returns 预算探针结论
 */
export function probeRemoteCompactionInputBudget(input: {
  /** 待压缩文本片段 */
  fragments: readonly string[];
  /** 上下文窗口（缺省或非正表示未知） */
  contextWindow?: number;
}): RemoteCompactionBudgetProbe {
  let textTokens = 0;
  for (const fragment of input.fragments) {
    textTokens += Buffer.byteLength(fragment, 'utf8');
  }
  const tokens = textTokens + REMOTE_COMPACTION_REQUEST_OVERHEAD_TOKENS;
  const window = input.contextWindow ?? 0;
  if (window <= 0) {
    return { tokens, fits: true, textFits: true };
  }
  return {
    tokens,
    fits: tokens <= window,
    textFits: textTokens + REMOTE_COMPACTION_REQUEST_OVERHEAD_TOKENS <= window,
  };
}
