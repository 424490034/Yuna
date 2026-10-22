/**
 * 行内工具协议增量解析
 *
 * 口径：
 * - 流式到达时逐块解析：只有「开始标记 + 结束标记」都到齐才产出调用，半截不得误判；
 * - 未闭合的调用块留在缓冲区等待后续块（`incomplete` 为 true）；
 * - 参数 JSON 解析失败不丢调用，标记 `valid: false` 交由调用方拒绝或重试；
 * - 非协议文本原样保留为可见文本。
 */
import { DIALECT_MARKERS, type DialectToolCall } from './types';

/** 单次解析结论 */
export interface DialectParseResult {
  /** 解析出的完整调用 */
  calls: DialectToolCall[];
  /** 未进入协议块的可见文本 */
  text: string;
  /** 缓冲区是否仍有未闭合的调用块 */
  incomplete: boolean;
}

/** 调用开始标记（带工具名前缀） */
const CALL_OPEN_PREFIX = DIALECT_MARKERS.callOpen;

/** 组装调用（参数 JSON 解析失败时保留原文） */
function toCall(name: string, rawArgs: string): DialectToolCall {
  const trimmed = rawArgs.trim();
  if (!trimmed) {
    return { name, args: {}, valid: true };
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return { name, args: parsed, valid: true };
  } catch {
    return { name, args: trimmed, valid: false };
  }
}

/**
 * 从完整文本解析调用（非增量）
 *
 * @param text 文本
 * @returns 解析结论
 */
export function parseToolCalls(text: string): DialectParseResult {
  const calls: DialectToolCall[] = [];
  let cursor = 0;
  let visible = '';

  while (cursor < text.length) {
    const openIndex = text.indexOf(CALL_OPEN_PREFIX, cursor);
    if (openIndex < 0) {
      visible += text.slice(cursor);
      break;
    }
    visible += text.slice(cursor, openIndex);
    const headerEnd = text.indexOf('">', openIndex + CALL_OPEN_PREFIX.length);
    if (headerEnd < 0) {
      return { calls, text: visible, incomplete: true };
    }
    const name = text.slice(openIndex + CALL_OPEN_PREFIX.length, headerEnd);
    const bodyStart = headerEnd + 2;
    const closeIndex = text.indexOf(DIALECT_MARKERS.callClose, bodyStart);
    if (closeIndex < 0) {
      return { calls, text: visible, incomplete: true };
    }
    calls.push(toCall(name, text.slice(bodyStart, closeIndex)));
    cursor = closeIndex + DIALECT_MARKERS.callClose.length;
  }

  return { calls, text: visible, incomplete: false };
}

/**
 * 计算可安全输出的可见文本长度
 *
 * 尾部若正好是调用开始标记的前缀（例如流式切在 `<tool_ca`），必须留在缓冲里，
 * 否则会先吐出半截标记、下一块又拼出完整标记，造成重复可见文本。
 *
 * @param buffer 当前缓冲
 * @returns 可安全输出的长度
 */
export function safeVisibleCut(buffer: string): number {
  const maxProbe = Math.min(CALL_OPEN_PREFIX.length - 1, buffer.length);
  for (let length = maxProbe; length > 0; length -= 1) {
    if (CALL_OPEN_PREFIX.startsWith(buffer.slice(buffer.length - length))) {
      return buffer.length - length;
    }
  }
  return buffer.length;
}

/** 增量解码器 */
export interface IncrementalToolCallDecoder {
  /** 追加文本块，返回本次可确定的部分 */
  push(chunk: string): DialectParseResult;
  /** 冲刷剩余缓冲（结束时调用；未闭合块会标记 incomplete） */
  flush(): DialectParseResult;
  /** 当前缓冲（调试用） */
  buffered(): string;
}

/**
 * 创建增量解码器
 *
 * @returns 解码器实例
 */
export function createIncrementalToolCallDecoder(): IncrementalToolCallDecoder {
  let buffer = '';

  /** 解析缓冲，保留未完成部分 */
  const consume = (): DialectParseResult => {
    const openIndex = buffer.indexOf(CALL_OPEN_PREFIX);
    if (openIndex < 0) {
      const cut = safeVisibleCut(buffer);
      const text = buffer.slice(0, cut);
      buffer = buffer.slice(cut);
      return { calls: [], text, incomplete: false };
    }

    // info 标记之前的文本可安全输出；标记起的部分单独解析
    const leading = buffer.slice(0, openIndex);
    const tail = buffer.slice(openIndex);
    const tailResult = parseToolCalls(tail);
    if (tailResult.incomplete) {
      buffer = tail;
      return { calls: [], text: leading, incomplete: true };
    }
    buffer = '';
    return { calls: tailResult.calls, text: leading + tailResult.text, incomplete: false };
  };

  return {
    /** 追加文本块 */
    push(chunk: string): DialectParseResult {
      buffer += chunk;
      return consume();
    },
    /** 冲刷剩余缓冲 */
    flush(): DialectParseResult {
      const result = parseToolCalls(buffer);
      buffer = '';
      return result;
    },
    /** 当前缓冲 */
    buffered(): string {
      return buffer;
    },
  };
}
