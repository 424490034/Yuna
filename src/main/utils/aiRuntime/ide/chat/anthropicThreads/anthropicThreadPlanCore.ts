/**
 * anthropicThreadPlanCore — message-threads 请求规划纯函数
 *
 * 每次请求都从「不带线程时的完整请求体」出发规划，客户端始终是事实来源：
 * - continue：服务端锚点新鲜、固定字段未变、历史仅追加时只发追加消息；
 * - create：其余情况发全量请求体 + thread:create；
 * - 无法线程化（压缩/上下文编辑/一次性消息）时返回 undefined，保持原请求。
 * 任何存疑都退化为全量上传，绝不产生与客户端分叉的会话。
 */

import type {
  AnthropicStoredMessage,
  AnthropicThreadChain,
  AnthropicThreadContentBlock,
  AnthropicThreadFingerprint,
  AnthropicThreadMessage,
  AnthropicThreadRecovery,
  AnthropicThreadRequest,
  AnthropicThreadTurnState,
} from './anthropicThreadTypes';

/** 线程 beta 标头（创建/继续请求携带） */
export const ANTHROPIC_MESSAGE_THREADS_BETA = 'message-threads-2026-08-12';

/** 锚点可续窗口：服务端在最后一次存储响应后保留 5 分钟，留出观测延迟余量 */
export const ANTHROPIC_THREAD_REUSE_WINDOW_MS = 270_000;

/** 连续被拒继续次数上限（达到后该会话禁用线程） */
export const ANTHROPIC_MAX_REFUSED_CONTINUES = 2;

/** 无线程语义的线程 400 错误文本（无 error_code 时兜底识别） */
const THREAD_ERROR_TEXT = /(?<!diagnostics\.)previous_message_id|\bthread\b.{0,3}(?:param|field|request|type|:)/i;

/** 明确的非线程错误码（400 兜底去线程化时跳过，避免掩盖鉴权/配额等真实错误） */
const NON_THREAD_ERROR_CODES = new Set([
  'authentication_error',
  'permission_error',
  'billing_error',
  'rate_limit_error',
  'overloaded_error',
  'not_found_error',
  'model_not_found',
  'request_too_large',
  'api_error',
]);

/** 新建会话链 */
export function createAnthropicThreadChain(): AnthropicThreadChain {
  return { refusedContinues: 0, disabled: false };
}

/** 新建单次请求规划状态 */
export function createAnthropicThreadTurnState(
  chain: AnthropicThreadChain,
  options?: { resendSystemAndTools?: boolean; rebuildOnInvalid?: boolean },
): AnthropicThreadTurnState {
  return {
    chain,
    forceCreate: false,
    unthreaded: false,
    resendSystemAndTools: options?.resendSystemAndTools === true,
    rebuildOnInvalid: options?.rebuildOnInvalid !== false,
  };
}

/** 读取请求体消息数组（形状不合法返回 undefined） */
export function readThreadMessages(body: Record<string, unknown>): AnthropicThreadMessage[] | undefined {
  const messages = body.messages;
  if (!Array.isArray(messages) || messages.length === 0) {
    return undefined;
  }
  const valid = messages.every(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as { role?: unknown }).role === 'string' &&
      'content' in (item as Record<string, unknown>),
  );
  return valid ? (messages as AnthropicThreadMessage[]) : undefined;
}

/** 请求体是否可由线程承载（无压缩、无一次性消息、无非保留类上下文编辑） */
export function isThreadable(body: Record<string, unknown>): boolean {
  if (body.compaction !== undefined || body.fallback_credit_token !== undefined) {
    return false;
  }
  const contextManagement = body.context_management;
  if (contextManagement && typeof contextManagement === 'object') {
    const edits = (contextManagement as { edits?: unknown }).edits;
    if (Array.isArray(edits)) {
      const unsupported = edits.some(
        (edit) =>
          typeof edit === 'object' &&
          edit !== null &&
          (edit as { type?: unknown }).type !== 'clear_thinking_20251015',
      );
      if (unsupported) {
        return false;
      }
    }
  }
  const messages = readThreadMessages(body);
  if (!messages) {
    return false;
  }
  return !messages.some((message) => message.clear_at === 'next_user_message');
}

/** 归一 beta 集合（去重排序；线程 beta 自身不计入指纹） */
export function normalizeThreadBetas(betaHeader: string): string {
  return [...new Set(
    betaHeader
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0 && item !== ANTHROPIC_MESSAGE_THREADS_BETA),
  )]
    .sort()
    .join(',');
}

/** 构造固定字段指纹（去除 cache_control 噪声） */
export function fingerprintOf(body: Record<string, unknown>, betaHeader: string): AnthropicThreadFingerprint {
  return {
    model: stripCacheControl(body.model),
    system: stripCacheControl(body.system),
    tools: stripCacheControl(body.tools),
    tool_choice: stripCacheControl(body.tool_choice),
    thinking: stripCacheControl(body.thinking),
    output_config: stripCacheControl(body.output_config),
    context_management: stripCacheControl(body.context_management),
    fallbacks: Array.isArray(body.fallbacks) && body.fallbacks.length > 0,
    betas: normalizeThreadBetas(betaHeader),
  };
}

/** 递归去除 cache_control（对比与指纹归一用） */
function stripCacheControl(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripCacheControl(item));
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'cache_control') {
      continue;
    }
    result[key] = stripCacheControl(entry);
  }
  return result;
}

/** 深比较（忽略 cache_control） */
function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(stripCacheControl(a)) === JSON.stringify(stripCacheControl(b));
}

/** 单条消息是否等价（忽略缓存断点） */
function sameMessage(a: AnthropicThreadMessage, b: AnthropicThreadMessage): boolean {
  if (a.role !== b.role || a.clear_at !== b.clear_at || !sameValue(a.output_config, b.output_config)) {
    return false;
  }
  if (typeof a.content === 'string' || typeof b.content === 'string') {
    const text = soleText(a.content);
    return text !== undefined && text === soleText(b.content);
  }
  if (a.content.length !== b.content.length) {
    return false;
  }
  return a.content.every((block, index) => sameValue(block, b.content[index]));
}

/** 字符串内容或仅含一个文本块的内容（缓存会把字符串改写为单文本块） */
function soleText(content: string | AnthropicThreadContentBlock[]): string | undefined {
  if (typeof content === 'string') {
    return content;
  }
  if (content.length !== 1 || content[0].type !== 'text') {
    return undefined;
  }
  for (const key of Object.keys(content[0])) {
    if (key !== 'type' && key !== 'text' && key !== 'cache_control') {
      return undefined;
    }
  }
  return typeof content[0].text === 'string' ? content[0].text : undefined;
}

/** 新消息是否在旧消息基础上严格追加（前缀逐条等价） */
export function extendsConversation(
  messages: readonly AnthropicThreadMessage[],
  held: readonly AnthropicThreadMessage[],
): boolean {
  if (messages.length <= held.length) {
    return false;
  }
  for (let index = 0; index < held.length; index += 1) {
    if (!sameMessage(messages[index], held[index])) {
      return false;
    }
  }
  return true;
}

/** 可挂断点的内容块类型 */
function isCacheableBlock(block: AnthropicThreadContentBlock): boolean {
  return (
    block.type === 'text' ||
    block.type === 'image' ||
    block.type === 'tool_use' ||
    block.type === 'tool_result'
  );
}

/**
 * 继续请求的追加消息断点：保留最新断点（写入本轮）并给首个追加块补断点
 * （读取上一请求缓存条目），其余断点剥离，避免超过每请求 4 断点上限。
 */
export function continueBreakpoints(appended: AnthropicThreadMessage[]): AnthropicThreadMessage[] {
  let template: unknown;
  let newest: [number, number] | undefined;
  let first: [number, number] | undefined;
  for (let m = 0; m < appended.length; m += 1) {
    const content = appended[m].content;
    if (typeof content === 'string') {
      first ??= [m, 0];
      continue;
    }
    for (let b = 0; b < content.length; b += 1) {
      const block = content[b];
      if (!first && isCacheableBlock(block)) {
        first = [m, b];
      }
      if (block.cache_control) {
        newest = [m, b];
        if (isCacheableBlock(block)) {
          template = block.cache_control;
        }
      }
    }
  }
  if (!template || !first) {
    return appended;
  }
  const isMarked = (m: number, b: number): boolean =>
    (m === first![0] && b === first![1]) || (newest !== undefined && m === newest[0] && b === newest[1]);
  return appended.map((message, m) => {
    if (m !== first![0] && typeof message.content === 'string') {
      return message;
    }
    const content: AnthropicThreadContentBlock[] =
      typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : message.content;
    let changed = typeof message.content === 'string';
    const next = content.map((block, b) => {
      if (!isMarked(m, b)) {
        if (!block.cache_control) {
          return block;
        }
        changed = true;
        const stripped: AnthropicThreadContentBlock = { ...block };
        delete stripped.cache_control;
        return stripped;
      }
      if (!isCacheableBlock(block) || block.cache_control) {
        return block;
      }
      changed = true;
      return { ...block, cache_control: { ...(template as Record<string, unknown>) } };
    });
    return changed ? { ...message, content: next } : message;
  });
}

/** 规划本次请求（同一请求体重试时返回同一结果） */
export function planAnthropicThreadRequest(
  state: AnthropicThreadTurnState,
  body: Record<string, unknown>,
  betaHeader: string,
  now = Date.now(),
): AnthropicThreadRequest | undefined {
  const chain = state.chain;
  if (state.unthreaded || chain.disabled || !isThreadable(body)) {
    state.planned = undefined;
    return undefined;
  }
  const planned = state.planned;
  if (planned && planned.body === body && planned.betaHeader === betaHeader) {
    return planned.request;
  }
  const fingerprint = fingerprintOf(body, betaHeader);
  const anchor = state.forceCreate ? undefined : (state.claimed ?? chain.anchor);
  const messages = readThreadMessages(body) as AnthropicThreadMessage[];
  let request: AnthropicThreadRequest;
  if (
    anchor &&
    now - anchor.storedAt < ANTHROPIC_THREAD_REUSE_WINDOW_MS &&
    sameValue(anchor.fingerprint, fingerprint) &&
    extendsConversation(messages, anchor.messages)
  ) {
    state.claimed = anchor;
    if (chain.anchor === anchor) {
      chain.anchor = undefined;
    }
    const continueBody: Record<string, unknown> = {
      ...body,
      messages: continueBreakpoints(messages.slice(anchor.messages.length)),
      thread: { type: 'continue', previous_message_id: anchor.messageId },
    };
    if (!state.resendSystemAndTools) {
      delete continueBody.system;
      delete continueBody.tools;
    }
    request = { kind: 'continue', body: continueBody };
  } else {
    request = { kind: 'create', body: { ...body, thread: { type: 'create' } } };
  }
  state.planned = { body, betaHeader, fingerprint, request };
  return request;
}

/** 识别线程类错误码（400/404；404 仅认 thread_not_found） */
export function classifyAnthropicThreadError(input: {
  status?: number;
  code?: string;
  message: string;
}): string | undefined {
  const status = input.status;
  if (status !== 400 && status !== 404) {
    return undefined;
  }
  if (input.code && input.code.startsWith('thread_')) {
    return input.code;
  }
  if (status === 404) {
    return input.message.includes('thread_not_found') ? 'thread_not_found' : undefined;
  }
  return THREAD_ERROR_TEXT.test(input.message) ? 'thread_invalid_request' : undefined;
}

/** 是否明确的非线程错误（错误码已表明与线程语义无关） */
function isClearlyNonThreadError(error: { code?: string }): boolean {
  return error.code !== undefined && NON_THREAD_ERROR_CODES.has(error.code);
}

/** 禁用会话链（清空锚点与进行中认领） */
function disableThreadChain(state: AnthropicThreadTurnState): void {
  state.chain.disabled = true;
  state.chain.anchor = undefined;
  state.claimed = undefined;
  state.unthreaded = true;
}

/** 被拒后的处置（未规划或非线程错误返回 undefined） */
export function recoverAnthropicThread(
  state: AnthropicThreadTurnState,
  error: { status?: number; code?: string; message: string },
): AnthropicThreadRecovery | undefined {
  const planned = state.planned;
  if (!planned) {
    return undefined;
  }
  const code = classifyAnthropicThreadError(error);
  if (!code) {
    // info 续发 400 且错误体无明确线程语义：无法归因时按线程失败兜底，
    // info 禁用该 provider/model/会话的线程并改走无状态重试一次（仅当非明确非线程错误）
    if (planned.request.kind === 'continue' && error.status === 400 && !isClearlyNonThreadError(error)) {
      state.planned = undefined;
      disableThreadChain(state);
      return 'unthreaded';
    }
    return undefined;
  }
  const kind = planned.request.kind;
  state.planned = undefined;
  // info 失效重建关闭：不重建线程，直接去线程化全量重发（会话内容仍完整）
  if (!state.rebuildOnInvalid) {
    disableThreadChain(state);
    return 'unthreaded';
  }
  if (code === 'thread_unsupported_request' || kind === 'create') {
    // info 组织级不支持或 create 本身被拒：该会话不再请求线程
    disableThreadChain(state);
    return 'unthreaded';
  }
  // info 继续失效（过期/未存储/已继续/字段漂移）：全量重放一次
  state.claimed = undefined;
  state.chain.refusedContinues += 1;
  if (state.chain.refusedContinues >= ANTHROPIC_MAX_REFUSED_CONTINUES) {
    disableThreadChain(state);
    return 'unthreaded';
  }
  state.forceCreate = true;
  return 'replay';
}

/** 记录本轮结束：存储锚点（无存储响应时清空锚点，下次重建线程） */
export function settleAnthropicThread(
  state: AnthropicThreadTurnState,
  stored: AnthropicStoredMessage | undefined,
  now = Date.now(),
): void {
  const planned = state.planned;
  // info 未规划（去线程化请求）不改变服务端线程形态
  if (!planned) {
    return;
  }
  if (planned.request.kind === 'continue' || !state.forceCreate) {
    state.chain.refusedContinues = 0;
  }
  if (!stored) {
    state.chain.anchor = undefined;
    return;
  }
  const messages = readThreadMessages(planned.body);
  if (!messages) {
    state.chain.anchor = undefined;
    return;
  }
  state.chain.anchor = {
    messageId: stored.messageId,
    messages: [...messages, stored.message],
    fingerprint: planned.fingerprint,
    storedAt: now,
  };
}
