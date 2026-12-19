/**
 * 官方计数请求的块结构构造
 *
 * 把落库历史（含结构化助手载荷）展开为与真实发送同口径的
 * tool_use/tool_result 块序列，保证计数口径与线上请求一致；
 * 构造失败时给出回退原因，由调用方降级字符串口径并记录日志。
 */
import { buildAssistantModelMessages } from '../chatHistoryReplayCore';
import type {
  AnthropicCountContentBlock,
  AnthropicCountMessage,
} from './anthropicCountTokensRequest';

/** 参与块结构计数的落库历史条目（与压缩门历史形状兼容） */
export interface CountBlockHistoryItem {
  /** 消息角色 */
  role: 'user' | 'assistant';
  /** 落库正文（assistant 可为结构化助手载荷 JSON） */
  content: string;
  /** 模型实际看到的 user 内容快照（缺省回退 content） */
  modelContent?: string;
}

/** 块结构构造结论（fallbackReason 非空表示应回退字符串口径） */
export interface BlockCountMessagesResult {
  /** 可计数消息（构造失败时为空数组） */
  messages: AnthropicCountMessage[];
  /** 回退原因（构造成功时缺省） */
  fallbackReason?: string;
}

/** 判定并读取记录形状（非对象返回 null） */
function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** 读取记录数组形状（非数组或元素非法时剔除） */
function asRecordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.map(asRecord).filter((item): item is Record<string, unknown> => item !== null)
    : [];
}

/** 读取字符串字段 */
function readString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
}

/** 结构化结果块 → 官方 tool_result 内容块（text 直转；media 转 base64 图片；其余降级文本占位） */
function toolResultBlockFromStructured(block: Record<string, unknown>): AnthropicCountContentBlock | null {
  const type = readString(block, 'type');
  if (type === 'text' && typeof block.text === 'string') {
    return { type: 'text', text: block.text };
  }
  if (type === 'media') {
    const mediaType = readString(block, 'mediaType') ?? 'application/octet-stream';
    const data = readString(block, 'data') ?? '';
    return { type: 'image', source: { type: 'base64', media_type: mediaType, data } };
  }
  const name = readString(block, 'tool_name');
  return name ? { type: 'text', text: `[工具引用: ${name}]` } : null;
}

/**
 * AI SDK tool-result 输出 → 官方 tool_result 内容
 *
 * 文本类输出转字符串；content 数组转块数组（错误输出附加 is_error 标记）。
 */
function buildToolResultContent(
  part: Record<string, unknown>,
): { content: string | AnthropicCountContentBlock[]; isError: boolean } {
  const output = asRecord(part.output);
  const outputType = readString(output ?? {}, 'type');
  if (outputType === 'text' || outputType === 'error-text') {
    const value = readString(output ?? {}, 'value') ?? '';
    return { content: value, isError: outputType === 'error-text' };
  }
  if (outputType === 'content') {
    const blocks = asRecordArray((output ?? {}).value)
      .map(toolResultBlockFromStructured)
      .filter((block): block is AnthropicCountContentBlock => block !== null);
    return { content: blocks, isError: false };
  }
  return { content: '', isError: false };
}

/** 消息组装器：追加时自动合并相邻同角色消息（官方端点要求角色严格交替） */
class AlternatingMessageList {
  /** 已组装的消息序列 */
  private readonly items: AnthropicCountMessage[] = [];

  /** 相邻同角色时把块平铺进上一条消息（字符串形态先升为块） */
  private mergeIntoLast(
    role: 'user' | 'assistant',
    blocks: AnthropicCountContentBlock[],
  ): boolean {
    const last = this.items[this.items.length - 1];
    if (!last || last.role !== role) {
      return false;
    }
    const merged = typeof last.content === 'string'
      ? [{ type: 'text', text: last.content } as AnthropicCountContentBlock]
      : [...last.content];
    last.content = [...merged, ...blocks];
    return true;
  }

  /** 把内容块并入指定角色的消息（相邻同角色时块数组平铺合并） */
  append(role: 'user' | 'assistant', blocks: AnthropicCountContentBlock[]): void {
    if (!this.mergeIntoLast(role, blocks)) {
      this.items.push({ role, content: blocks });
    }
  }

  /** 追加纯文本内容（单条保持字符串形态；相邻同角色转块平铺，与真实发送合并口径一致） */
  appendText(role: 'user' | 'assistant', text: string): void {
    if (!this.mergeIntoLast(role, [{ type: 'text', text }])) {
      this.items.push({ role, content: text });
    }
  }

  /** 取最终序列（剔除空内容消息） */
  toMessages(): AnthropicCountMessage[] {
    return this.items.filter((message) => message.content.length > 0);
  }
}

/**
 * 单条落库历史 → 官方可计数消息（零或多条）
 *
 * user 走文本快照；assistant 经真实发送同口径回放展开后转官方块格式；
 * 配对异常抛错由外层捕获收敛为回退原因。
 */
function appendHistoryItem(input: {
  /** 落库历史条目 */
  item: CountBlockHistoryItem;
  /** 目标消息组装器 */
  list: AlternatingMessageList;
  /** 跨消息 toolCallId 去重集合（与真实发送共享同一语义） */
  seenToolCallIds: Set<string>;
  /** 尚未配对 tool_result 的 tool_use id 集合 */
  openToolUseIds: Set<string>;
}): void {
  const { item, list, seenToolCallIds, openToolUseIds } = input;
  if (item.role === 'user') {
    const text = item.modelContent ?? item.content;
    if (text) {
      list.appendText('user', text);
    }
    return;
  }
  const replayed = buildAssistantModelMessages(item.content, seenToolCallIds);
  /** 待落 user 消息的工具结果块（tool_result 必须紧跟 tool_use 之后的 user 消息） */
  const pendingResults: AnthropicCountContentBlock[] = [];
  /** 落定待发工具结果块 */
  const flushResults = (): void => {
    if (pendingResults.length > 0) {
      list.append('user', pendingResults.splice(0, pendingResults.length));
    }
  };
  /** 回放 assistant 块 → 官方 assistant 内容块 */
  const buildAssistantBlocks = (raw: Record<string, unknown>): AnthropicCountContentBlock | null => {
    const blockType = readString(raw, 'type');
    if (blockType === 'text' && typeof raw.text === 'string') {
      return { type: 'text', text: raw.text };
    }
    if (blockType === 'tool-call') {
      const id = readString(raw, 'toolCallId') ?? '';
      openToolUseIds.add(id);
      return { type: 'tool_use', id, name: readString(raw, 'toolName') ?? '', input: raw.input ?? {} };
    }
    if (blockType === 'reasoning') {
      const integrity = asRecord(asRecord(raw.providerOptions ?? {})?.anthropic);
      const signature = readString(integrity ?? {}, 'signature');
      const redacted = readString(integrity ?? {}, 'redactedData');
      if (signature) {
        const thinking = typeof raw.text === 'string' ? raw.text : '';
        return { type: 'thinking', thinking, signature };
      }
      if (redacted) {
        return { type: 'redacted_thinking', data: redacted };
      }
    }
    return null;
  };
  /** 回放 tool-result 块 → 官方 tool_result 内容块（配对缺失抛错回退） */
  const buildToolResultBlock = (raw: Record<string, unknown>): AnthropicCountContentBlock => {
    const id = readString(raw, 'toolCallId') ?? '';
    if (!openToolUseIds.has(id)) {
      throw new Error(`tool_result ${id} 缺少配对的 tool_use 块`);
    }
    openToolUseIds.delete(id);
    const built = buildToolResultContent(raw);
    return {
      type: 'tool_result',
      tool_use_id: id,
      content: built.content,
      ...(built.isError ? { is_error: true } : {}),
    };
  };
  for (const message of replayed) {
    const shape = asRecord(message);
    if (!shape) {
      continue;
    }
    if (shape.role === 'assistant') {
      // info 纯文本回放（含畸形载荷整条降级）content 为字符串，直接按文本并入
      if (typeof shape.content === 'string') {
        flushResults();
        list.appendText('assistant', shape.content);
        continue;
      }
      const blocks = asRecordArray(shape.content)
        .map(buildAssistantBlocks)
        .filter((block): block is AnthropicCountContentBlock => block !== null);
      if (blocks.length > 0) {
        flushResults();
        list.append('assistant', blocks);
      }
      continue;
    }
    for (const raw of asRecordArray(shape.content)) {
      if (readString(raw, 'type') === 'tool-result') {
        pendingResults.push(buildToolResultBlock(raw));
      }
    }
  }
  flushResults();
}

/**
 * 构造官方计数请求的块结构消息
 *
 * 与真实发送同口径（同一回放内核），保证 tool_use/tool_result 块参与计数；
 * 任何构造异常（配对缺失/序列非法）都收敛为回退原因，不向上抛出。
 */
export function buildBlockCountMessages(
  history: readonly CountBlockHistoryItem[],
): BlockCountMessagesResult {
  if (history.length === 0) {
    return { messages: [], fallbackReason: '历史为空' };
  }
  const list = new AlternatingMessageList();
  // info 跨消息 toolCallId 去重与真实发送共享同一语义（分支/恢复场景防 id 冲突）
  const seenToolCallIds = new Set<string>();
  const openToolUseIds = new Set<string>();
  try {
    for (const item of history) {
      appendHistoryItem({ item, list, seenToolCallIds, openToolUseIds });
    }
  } catch (err) {
    return {
      messages: [],
      fallbackReason: err instanceof Error ? err.message : '块结构构造失败',
    };
  }
  const messages = list.toMessages();
  if (messages.length === 0) {
    return { messages: [], fallbackReason: '无有效可计数内容' };
  }
  return { messages };
}
