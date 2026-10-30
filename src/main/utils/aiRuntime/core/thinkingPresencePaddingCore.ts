/**
 * 思考占位补齐纯核心 — 严格 Anthropic 兼容端点的思考块存在性要求
 *
 * 部分严格校验的 Anthropic 兼容端点在思考模式下要求当前轮窗口内每条 assistant
 * 消息都携带 thinking 块，缺块时整体 400（「content[].thinking in the thinking mode
 * must be passed back to the API」）。语义要点：
 * - 仅当前轮窗口内补：窗口起点为最后一条带非空文本的 user 消息，其后的 assistant
 *   轮才是本轮窗口；轮前历史豁免（实测追加一条 user 提示后窗口前移，历史缺块轮被接受）；
 * - 无带文本 user 消息时窗口起点视为 -1，全部 assistant 轮视为在窗（保守补齐）；
 * - 占位文本必须非空白：部分网关适配器会在请求体规范化时丢弃空文本思考块，占位即失效；
 * - 仅 thinking 块满足存在性校验：脱敏思考密文（redacted_thinking）不充数，
 *   仅携带密文的轮仍需补占位；已有思考块的轮不重复补。
 */
import type { LanguageModelV3Prompt, SharedV3ProviderOptions } from '@ai-sdk/provider';

// info 占位思考文本（非空白；空文本会被部分网关适配器丢弃，占位即失效）
export const THINKING_PRESENCE_PLACEHOLDER = '(no reasoning was returned for this turn)';

/** 读取 providerOptions 中的 anthropic 分组（鸭子类型，缺失返回 undefined） */
function readAnthropicOptions(providerOptions: unknown): Record<string, unknown> | undefined {
  if (!providerOptions || typeof providerOptions !== 'object') {
    return undefined;
  }
  const anthropic = (providerOptions as Record<string, unknown>).anthropic;
  return anthropic && typeof anthropic === 'object' ? (anthropic as Record<string, unknown>) : undefined;
}

// info 请求级 anthropic thinking 是否启用（enabled/adaptive；未配置视为未启用，不补占位）
export function isAnthropicThinkingEnabled(providerOptions?: SharedV3ProviderOptions): boolean {
  const anthropic = readAnthropicOptions(providerOptions);
  const thinking = anthropic?.thinking;
  if (!thinking || typeof thinking !== 'object') {
    return false;
  }
  const type = (thinking as Record<string, unknown>).type;
  return type === 'enabled' || type === 'adaptive';
}

/**
 * 定位当前轮窗口起点：最后一条含非空文本的 user 消息下标。
 * 无文本的 user 消息（如仅附件回执）不移动窗口；找不到时返回 -1（全部 assistant 轮视为在窗）。
 */
export function findCurrentTurnWindowStart(prompt: LanguageModelV3Prompt): number {
  for (let index = prompt.length - 1; index >= 0; index--) {
    const message = prompt[index];
    if (!message || message.role !== 'user' || !Array.isArray(message.content)) {
      continue;
    }
    const hasText = message.content.some(
      (part) => part.type === 'text' && typeof part.text === 'string' && part.text.trim().length > 0,
    );
    if (!hasText) {
      continue;
    }
    return index;
  }
  return -1;
}

/** 读取 reasoning part 的 anthropic providerOptions（鸭子类型，缺失返回 undefined） */
function readPartAnthropicOptions(part: unknown): Record<string, unknown> | undefined {
  if (!part || typeof part !== 'object') {
    return undefined;
  }
  const options = (part as Record<string, unknown>).providerOptions;
  return readAnthropicOptions(options);
}

// info assistant 消息在 wire 上是否已携带 thinking 块（带签名的 reasoning part；脱敏密文块不算）
function carriesWireThinkingBlock(message: LanguageModelV3Prompt[number]): boolean {
  if (!Array.isArray(message.content)) {
    return false;
  }
  return message.content.some((part) => {
    if (part.type !== 'reasoning') {
      return false;
    }
    const anthropic = readPartAnthropicOptions(part);
    // info 空串签名也计入存在性（序列化层仅按「签名键存在」判定，presence 校验同样只看存在性）
    return anthropic != null && anthropic.signature != null;
  });
}

/** 补占位结果（零变更时 prompt 保持原引用） */
export interface ThinkingPresencePadResult {
  /** 补占位后的 prompt（无变更时与入参同引用） */
  prompt: LanguageModelV3Prompt;
  /** 实际补占位的 assistant 轮数 */
  paddedCount: number;
}

/**
 * 执行当前轮思考占位补齐：窗口起点之后（含起点为 -1 的全部）缺 wire 思考块的
 * assistant 轮，在内容头部补一条带空签名的占位思考 part（空签名会被序列化层
 * 按存在性放行，与严格端点「只看存在、签名可为空」的口径一致）。
 */
export function padThinkingPresence(prompt: LanguageModelV3Prompt): ThinkingPresencePadResult {
  // info 窗口起点：其后 assistant 轮属当前轮窗口；-1 表示无带文本 user（全部轮视为在窗）
  const windowStart = findCurrentTurnWindowStart(prompt);
  let paddedCount = 0;
  const next = prompt.map((message, index) => {
    if (message.role !== 'assistant' || !Array.isArray(message.content)) {
      return message;
    }
    // info 轮前历史豁免（下标不晚于窗口起点不补）；已有思考块的轮不重复补
    if (index <= windowStart || carriesWireThinkingBlock(message)) {
      return message;
    }
    paddedCount += 1;
    const padPart = {
      type: 'reasoning' as const,
      text: THINKING_PRESENCE_PLACEHOLDER,
      providerOptions: { anthropic: { signature: '' } },
    };
    return { ...message, content: [padPart, ...message.content] };
  });
  return { prompt: paddedCount > 0 ? next : prompt, paddedCount };
}
