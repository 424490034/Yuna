/**
 * 行内工具协议增量解析
 *
 * 口径：
 * - 流式到达时逐块解析：只有「开始标记 + 结束标记」都到齐才产出调用，半截不得误判；
 * - 未闭合的调用块留在缓冲区等待后续块（`incomplete` 为 true）；
 * - 参数解析失败不丢调用，标记 `valid: false` 交由调用方拒绝或重试；
 * - 非协议文本原样保留为可见文本，片段保持原有顺序。
 */
import {
  DIALECT_PROFILES,
  getDialectProfile,
  type DialectId,
  type DialectProfile,
  type DialectToolCall,
} from './types';
import { createDeepSeekToolCallDecoder } from './deepseekDecoder';
import { createGeminiToolCallDecoder, parseGeminiToolCalls } from './geminiDecoder';
import { hasQwenFunctionBlock, parseQwenFunctionBlocks } from './qwenFunctionBlock';
import {
  parseDeepSeekCallBody,
  parseGlmCallBody,
  parseKimiCallBody,
} from './tokenJsonShape';
import { invalidToolCallArguments } from './incompleteCall';
import { parseToolArgumentsJson } from '../toolArgumentsCore';

/** 解析片段（保持文本与调用的原始顺序） */
export type DialectSegment =
  | { type: 'text'; text: string }
  | { type: 'call'; call: DialectToolCall };

/** 单次解析结论 */
export interface DialectParseResult {
  /** 解析出的完整调用 */
  calls: DialectToolCall[];
  /** 未进入协议块的可见文本 */
  text: string;
  /** 缓冲区是否仍有未闭合的调用块 */
  incomplete: boolean;
  /** 保持顺序的文本/调用片段（流式接线使用） */
  segments: DialectSegment[];
}

/** 需要暂留半帧的标记前缀（含多方言包装标签与登记方言的结构标记） */
const HOLD_PREFIXES: readonly string[] = Array.from(
  new Set([
    '<tool_catalog>',
    '<tool_call',
    '<tool_call name="',
    '<tool_call>',
    '</tool_call>',
    '<invoke',
    '<invoke name="',
    '</invoke>',
    '<function_calls',
    '</function_calls>',
    '<tool_calls',
    '</tool_calls>',
    '<antml:invoke',
    '</antml:invoke>',
    '<antml:function_calls',
    '</antml:function_calls>',
    // info 登记方言的全部结构标记（声明驱动，新增方言自动纳入半帧保留）
    // info gemini 的 ``` 围栏前缀过于通用，由专用解码器自行持有半帧，不并入全局保留集
    ...Object.values(DIALECT_PROFILES)
      .filter((profile) => profile.id !== 'gemini')
      .flatMap((profile) => [
        profile.callOpen,
        profile.callClose,
        ...(profile.argSeparator ? [profile.argSeparator] : []),
        ...(profile.wrappers ?? []).flat(),
      ]),
  ]),
);

/** 包装标签（非可见文本，解析时丢弃） */
const WRAPPER_TOKENS: readonly string[] = [
  '<function_calls>',
  '</function_calls>',
  '<tool_calls>',
  '</tool_calls>',
  '<antml:function_calls>',
  '</antml:function_calls>',
  '<antml:tool_calls>',
  '</antml:tool_calls>',
  // info kimi 区段包装（deepseek 由专用解码器消化，不经此处）
  '<|tool_calls_section_begin|>',
  '<|tool_calls_section_end|>',
  // info minimax 调用包裹（内部 invoke/parameter 走 anthropic 形状解析）
  '<minimax:tool_call>',
  '</minimax:tool_call>',
];

/** 解析 JSON 参数（失败保留原文） */
function toJsonCall(name: string, rawArgs: string): DialectToolCall {
  const trimmed = rawArgs.trim();
  if (!trimmed) {
    return { name, args: {}, valid: true };
  }
  try {
    return { name, args: parseToolArgumentsJson(trimmed), valid: true };
  } catch (error) {
    return { name, args: invalidToolCallArguments(trimmed, error), valid: false };
  }
}

/**
 * 解析 JSON 标签形状（qwen/hermes：`<tool_call>{"name":..,"arguments":..}</tool_call>`）。
 * 命中 Qwen 聊天模板函数块时先自愈为调用，再回落 JSON。
 */
function parseJsonTagBody(rawArgs: string): DialectToolCall[] {
  // info 聊天模板泄漏的 `<function=…><parameter=…>` 函数块优先自愈（可多个）
  if (hasQwenFunctionBlock(rawArgs)) {
    return parseQwenFunctionBlocks(rawArgs).map((call) => ({
      name: call.name,
      args: call.args,
      valid: true,
    }));
  }
  const trimmed = rawArgs.trim();
  if (!trimmed) {
    return [];
  }
  try {
    const parsed = parseToolArgumentsJson(trimmed) as Record<string, unknown>;
    const name = typeof parsed.name === 'string' ? parsed.name : '';
    if (!name) {
      return [];
    }
    const args = parsed.arguments ?? parsed.parameters ?? {};
    return [{ name, args, valid: true }];
  } catch {
    return [];
  }
}

/** 反转义 XML 文本 */
function unescapeXml(text: string): string {
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

/** 按方言形状解析调用体（声明驱动分发，json-tag 可返回多个） */
function parseCallBody(
  body: string,
  headerName: string,
  profile: DialectProfile,
): DialectToolCall[] {
  switch (profile.shape) {
    case 'json-tag':
      return parseJsonTagBody(body);
    case 'anthropic-xml':
      return [parseAnthropicInvoke(headerName, body)];
    case 'deepseek-token':
      return toCallArray(parseDeepSeekCallBody(body, profile));
    case 'kimi-token':
      return toCallArray(parseKimiCallBody(body, profile));
    case 'glm-key-value':
      return toCallArray(parseGlmCallBody(body, profile));
    case 'harmony-channel':
      // info harmony 调用体是单行 JSON 参数对象
      return [toJsonCall(headerName, body)];
    default:
      return [toJsonCall(headerName, body)];
  }
}

/** 单调用可空结果收敛为数组 */
function toCallArray(call: DialectToolCall | null): DialectToolCall[] {
  return call ? [call] : [];
}

/** anthropic 形状：`<invoke name="X"><parameter name="k">v</parameter>...</invoke>` */
function parseAnthropicInvoke(name: string, body: string): DialectToolCall {
  const args: Record<string, unknown> = {};
  const pattern = /<parameter\s+name="([^"]+)">([\s\S]*?)<\/parameter>/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(body)) !== null) {
    const key = match[1];
    const rawValue = unescapeXml(match[2]).trim();
    try {
      args[key] = JSON.parse(rawValue) as unknown;
    } catch {
      args[key] = rawValue;
    }
  }
  if (Object.keys(args).length === 0) {
    return toJsonCall(name, body);
  }
  return { name, args, valid: true };
}

/** 提取开始标记后的名字与正文起点（令牌/键值形状名字在调用体内，先留空） */
function readHeader(
  text: string,
  openIndex: number,
  profile: DialectProfile,
): { name: string; bodyStart: number } | null {
  if (
    profile.shape === 'json-tag' ||
    profile.shape === 'deepseek-token' ||
    profile.shape === 'kimi-token' ||
    profile.shape === 'glm-key-value'
  ) {
    return { name: '', bodyStart: openIndex + profile.callOpen.length };
  }
  if (profile.shape === 'harmony-channel') {
    // info 名字位于 callOpen 与 <|message|> 之间，正文随后到 <|call|>
    const prefixEnd = openIndex + profile.callOpen.length;
    const marker = '<|message|>';
    const messageIndex = text.indexOf(marker, prefixEnd);
    if (messageIndex < 0) {
      return null;
    }
    // info 头部可能带 <|constrain|>json 约束标记：名字截到约束标记之前
    const rawName = text.slice(prefixEnd, messageIndex);
    const constrainIndex = rawName.indexOf('<|constrain|>');
    const name = (constrainIndex >= 0 ? rawName.slice(0, constrainIndex) : rawName).trim();
    return { name, bodyStart: messageIndex + marker.length };
  }
  const prefixEnd = openIndex + profile.callOpen.length;
  const headerEnd = text.indexOf('">', prefixEnd);
  if (headerEnd < 0) {
    return null;
  }
  return { name: text.slice(prefixEnd, headerEnd), bodyStart: headerEnd + 2 };
}

/** 移除包装标签 */
function stripWrappers(text: string): string {
  let output = text;
  for (const token of WRAPPER_TOKENS) {
    output = output.split(token).join('');
  }
  return output;
}

/** 追加可见文本片段（空文本跳过） */
function pushText(segments: DialectSegment[], text: string): void {
  const stripped = stripWrappers(text);
  if (stripped) {
    segments.push({ type: 'text', text: stripped });
  }
}

/**
 * 从完整文本解析调用（非增量）
 *
 * @param text 文本
 * @param dialectId 方言标识（缺省本仓默认）
 * @returns 解析结论
 */
export function parseToolCalls(text: string, dialectId: DialectId = 'yuan'): DialectParseResult {
  if (dialectId === 'deepseek') {
    // info 专用解码器承载修复语义，非增量入口复用同一条解析链
    const decoder = createDeepSeekToolCallDecoder();
    const pushed = decoder.push(text);
    const flushed = decoder.flush();
    return {
      calls: [...pushed.calls, ...flushed.calls],
      text: pushed.text + flushed.text,
      incomplete: pushed.incomplete || flushed.incomplete,
      segments: [...pushed.segments, ...flushed.segments],
    };
  }
  if (dialectId === 'gemini') {
    // info Pythonic tool_code 围栏由专用解码器承载（可多调用/列表形态）
    return parseGeminiToolCalls(text);
  }
  const profile = getDialectProfile(dialectId);
  const calls: DialectToolCall[] = [];
  const segments: DialectSegment[] = [];
  let cursor = 0;
  let visible = '';

  while (cursor < text.length) {
    const openIndex = text.indexOf(profile.callOpen, cursor);
    if (openIndex < 0) {
      visible += text.slice(cursor);
      pushText(segments, text.slice(cursor));
      break;
    }
    visible += text.slice(cursor, openIndex);
    pushText(segments, text.slice(cursor, openIndex));
    const header = readHeader(text, openIndex, profile);
    if (!header) {
      return { calls, text: stripWrappers(visible), incomplete: true, segments };
    }
    const closeIndex = text.indexOf(profile.callClose, header.bodyStart);
    if (closeIndex < 0) {
      return { calls, text: stripWrappers(visible), incomplete: true, segments };
    }
    const body = text.slice(header.bodyStart, closeIndex);
    const parsedCalls = parseCallBody(body, header.name, profile);
    if (parsedCalls.length > 0) {
      for (const call of parsedCalls) {
        calls.push(call);
        segments.push({ type: 'call', call });
      }
    } else if (profile.shape === 'json-tag') {
      // info 解析不出调用的 json 标签区段是模型原文，按可见文本保留，避免静默吞掉
      const literal = profile.callOpen + body + profile.callClose;
      visible += literal;
      pushText(segments, literal);
    }
    cursor = closeIndex + profile.callClose.length;
  }

  return { calls, text: stripWrappers(visible), incomplete: false, segments };
}

/**
 * 计算可安全输出的可见文本长度
 *
 * 尾部若正好是任一标记的前缀（例如流式切在 `<tool_ca`），必须留在缓冲里，
 * 否则会先吐出半截标记、下一块又拼出完整标记，造成重复可见文本。
 *
 * @param buffer 当前缓冲
 * @returns 可安全输出的长度
 */
export function safeVisibleCut(buffer: string): number {
  let cut = buffer.length;
  for (const marker of HOLD_PREFIXES) {
    const maxProbe = Math.min(marker.length - 1, buffer.length);
    for (let length = maxProbe; length > 0; length -= 1) {
      if (marker.startsWith(buffer.slice(buffer.length - length))) {
        cut = Math.min(cut, buffer.length - length);
        break;
      }
    }
  }
  return cut;
}

/**
 * 从未闭合调用体提取已知工具名（令牌/标签/键值形状兜底）
 *
 * @param body 调用体（header.bodyStart 之后）
 * @param profile 方言配置
 * @param headerName 头部解析出的名字（attribute/anthropic/harmony）
 * @returns 工具名；无法确定时为空串
 */
function extractIncompleteCallName(
  body: string,
  profile: DialectProfile,
  headerName: string,
): string {
  if (headerName) {
    return headerName;
  }
  if (profile.shape === 'json-tag') {
    // info qwen/hermes 名字在 JSON 体内，截断时仍可从前缀提取
    const match = /"name"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(body);
    return match ? match[1] : '';
  }
  if (profile.shape === 'kimi-token') {
    // info kimi 调用体为 `functions.NAME:INDEX` 前缀
    const match = /^\s*functions\.([^:\s]+)/.exec(body);
    return match ? match[1] : '';
  }
  if (profile.shape === 'glm-key-value') {
    // info glm 名字位于正文开头到首个键标记/换行之前
    const keyIndex = body.indexOf(profile.argKeyOpen ?? '<arg_key>');
    const lineBreak = body.indexOf('\n');
    let end = keyIndex >= 0 ? keyIndex : lineBreak;
    if (lineBreak >= 0 && (end < 0 || lineBreak < end)) {
      end = lineBreak;
    }
    return (end >= 0 ? body.slice(0, end) : body).trim();
  }
  if (profile.shape === 'deepseek-token') {
    const separator = profile.argSeparator;
    const cut = separator ? body.indexOf(separator) : -1;
    return (cut >= 0 ? body.slice(0, cut) : body).trim();
  }
  return '';
}

/**
 * 定位尾部未闭合调用的开始标记下标（跳过已完整闭合的调用）
 *
 * @param text 待解析文本
 * @param profile 方言配置
 * @returns 未闭合调用开始标记下标；无则 -1
 */
function findTrailingIncompleteOpenIndex(text: string, profile: DialectProfile): number {
  let cursor = 0;
  while (cursor < text.length) {
    const openIndex = text.indexOf(profile.callOpen, cursor);
    if (openIndex < 0) {
      return -1;
    }
    const header = readHeader(text, openIndex, profile);
    if (!header) {
      return openIndex;
    }
    const closeIndex = text.indexOf(profile.callClose, header.bodyStart);
    if (closeIndex < 0) {
      return openIndex;
    }
    cursor = closeIndex + profile.callClose.length;
  }
  return -1;
}

/**
 * 把尾部未闭合调用收敛为带诊断哨兵的工具调用（名字不可知时返回 null）
 *
 * @param text 待解析文本
 * @param openIndex 未闭合调用开始标记下标
 * @param profile 方言配置
 * @returns 未闭合调用（valid=false）或 null
 */
function salvageIncompleteCall(
  text: string,
  openIndex: number,
  profile: DialectProfile,
): DialectToolCall | null {
  const header = readHeader(text, openIndex, profile);
  if (!header) {
    return null;
  }
  const name = extractIncompleteCallName(text.slice(header.bodyStart), profile, header.name);
  if (!name) {
    return null;
  }
  return {
    name,
    args: invalidToolCallArguments(
      text.slice(openIndex),
      new Error('Incomplete in-band tool call'),
    ),
    valid: false,
  };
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
 * @param dialectId 方言标识
 * @returns 解码器实例
 */
export function createIncrementalToolCallDecoder(
  dialectId: DialectId = 'yuan',
): IncrementalToolCallDecoder {
  if (dialectId === 'deepseek') {
    return createDeepSeekToolCallDecoder();
  }
  if (dialectId === 'gemini') {
    return createGeminiToolCallDecoder();
  }
  const profile = getDialectProfile(dialectId);
  let buffer = '';

  /** 解析缓冲，保留未完成部分 */
  const consume = (): DialectParseResult => {
    const openIndex = buffer.indexOf(profile.callOpen);
    if (openIndex < 0) {
      const cut = safeVisibleCut(buffer);
      const text = buffer.slice(0, cut);
      buffer = buffer.slice(cut);
      const segments: DialectSegment[] = [];
      pushText(segments, text);
      return { calls: [], text: stripWrappers(text), incomplete: false, segments };
    }

    // info 标记之前的文本可安全输出；标记起的部分单独解析
    const leading = buffer.slice(0, openIndex);
    const tail = buffer.slice(openIndex);
    // info 尾部若是任一标记的前缀（如完整调用后紧跟半截 `<tool_ca`），必须留到下一块，
    // info 否则半截标记会被当作可见文本吐出、下一块拼回完整标记时调用丢失
    const tailCut = safeVisibleCut(tail);
    const tailResult = parseToolCalls(tail.slice(0, tailCut), dialectId);
    if (tailResult.incomplete) {
      buffer = tail;
      const segments: DialectSegment[] = [];
      pushText(segments, leading);
      return { calls: [], text: stripWrappers(leading), incomplete: true, segments };
    }
    buffer = tail.slice(tailCut);
    const segments: DialectSegment[] = [];
    pushText(segments, leading);
    segments.push(...tailResult.segments);
    return {
      calls: tailResult.calls,
      text: stripWrappers(leading + tailResult.text),
      incomplete: false,
      segments,
    };
  };

  return {
    /** 追加文本块 */
    push(chunk: string): DialectParseResult {
      buffer += chunk;
      return consume();
    },
    /** 冲刷剩余缓冲（未闭合调用收敛为诊断哨兵调用，不丢调用） */
    flush(): DialectParseResult {
      const result = parseToolCalls(buffer, dialectId);
      const openIndex = result.incomplete
        ? findTrailingIncompleteOpenIndex(buffer, profile)
        : -1;
      const salvaged = openIndex >= 0 ? salvageIncompleteCall(buffer, openIndex, profile) : null;
      if (!salvaged) {
        // info json 标签区段无法收敛为调用（如未闭合的函数块）时按可见文本保留，不静默吞掉
        if (result.incomplete && profile.shape === 'json-tag' && openIndex >= 0) {
          const leftover = buffer.slice(openIndex);
          buffer = '';
          const segments = [...result.segments];
          pushText(segments, leftover);
          return { ...result, text: stripWrappers(result.text + leftover), segments };
        }
        buffer = '';
        return result;
      }
      buffer = '';
      return {
        ...result,
        calls: [...result.calls, salvaged],
        segments: [...result.segments, { type: 'call', call: salvaged }],
      };
    },
    /** 当前缓冲 */
    buffered(): string {
      return buffer;
    },
  };
}
