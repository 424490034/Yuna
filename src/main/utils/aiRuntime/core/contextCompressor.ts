import { generateText, type ModelMessage } from 'ai';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { aiLogger } from '../../logger';
import { base64ImageSize, dataUrlImageSize, estimateImageTokens } from './imageTokensCore';

// ─── Token 估算 ───

// info 按字符数/2 估算 token 数（中英文混合场景下的粗糙近似）
// info 中文 1 字符 ≈ 1-2 token，英文 1 字符 ≈ 0.25 token，取 0.5 作为折中
export function estimateTokens(text: string): number {
  // info 空字符串不计 token（修复 Math.max(1, 0) 导致空内容被计 1 token）
  if (!text) return 0;

  let chineseChars = 0;
  let otherChars = 0;

  for (const ch of text) {
    // info 使用 codePointAt 获取 Unicode 码点（正确处理 CJK 扩展 B/emoji 等代理对字符）
    const code = ch.codePointAt(0) ?? 0;
    // info 中文字符范围（含 CJK 扩展 B）：约 1.5 token/字
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x20000 && code <= 0x2a6df) ||
      (code >= 0xf900 && code <= 0xfaff)
    ) {
      chineseChars++;
    } else {
      otherChars++;
    }
  }

  // info 中文按 1.5 token/字，英文/符号按 0.3 token/字符
  return Math.max(1, Math.ceil(chineseChars * 1.5 + otherChars * 0.3));
}

// info 估算单条 ModelMessage 的 token 数
function estimateMessageTokens(message: ModelMessage): number {
  let total = 0;

  // info role 字段 ≈ 1 token
  total += 1;

  if (typeof message.content === 'string') {
    total += estimateTokens(message.content);
  } else if (Array.isArray(message.content)) {
    for (const part of message.content) {
      if (typeof part === 'string') {
        total += estimateTokens(part);
      } else if (part && typeof part === 'object' && 'type' in part) {
        const p = part as {
          type: string;
          text?: string;
          name?: string;
          url?: string;
          image?: unknown;
        };
        // info text part
        if (p.type === 'text' && p.text) {
          total += estimateTokens(p.text);
        }
        // info image part（按图片像素维度计价）
        else if (p.type === 'image') {
          // info 字符串（data URL / 纯 base64）解码像素尺寸后按平铺规则计；二进制块与远程 URL 按细节档满预算
          const image = p.image;
          const size =
            typeof image === 'string'
              ? (dataUrlImageSize(image) ?? base64ImageSize(image))
              : null;
          total += estimateImageTokens(size);
        }
        // info tool-call part
        else if (p.type === 'tool-call') {
          const tc = p as { type: string; toolName?: string; args?: unknown };
          total += 3; // info type + toolCallId + toolName
          if (tc.args) {
            total += estimateTokens(JSON.stringify(tc.args));
          }
        }
        // info tool-result part
        else if (p.type === 'tool-result') {
          const tr = p as { type: string; toolName?: string; result?: unknown };
          total += 3;
          if (tr.result !== undefined) {
            total += estimateTokens(JSON.stringify(tr.result));
          }
        }
        // info reasoning part
        else if (p.type === 'reasoning') {
          const r = p as { type: string; text?: string };
          if (r.text) {
            total += estimateTokens(r.text);
          }
        }
        // info 其他 part 类型：保守估算
        else {
          total += estimateTokens(JSON.stringify(p));
        }
      }
    }
  }

  return total;
}

// info 估算消息列表的总 token 数
export function estimateMessagesTokens(messages: ModelMessage[]): number {
  let total = 0;
  for (const msg of messages) {
    total += estimateMessageTokens(msg);
  }
  return total;
}

// info 估算完整请求的 token 数（系统提示词 + 消息列表 + 用户消息）
export function estimateRequestTokens(
  systemPrompt: string,
  messages: ModelMessage[],
  userMessage: string,
): number {
  return (
    estimateTokens(systemPrompt) +
    estimateMessagesTokens(messages) +
    estimateTokens(userMessage)
  );
}

// ─── 消息裁剪（Token 级别） ───

// info 本地估算计数器（供超窗预判与输出预算拟合共享）
export const estimateTokenCounter = {
  // info 计数若干文本片段
  countTokens: (fragments: readonly string[]): number => {
    let total = 0;
    for (const fragment of fragments) {
      total += estimateTokens(fragment);
    }
    return total;
  },
  // info 计数消息序列
  countMessages: (messages: readonly unknown[]): number =>
    estimateMessagesTokens(messages as ModelMessage[]),
  // info 计数单条消息
  countMessage: (message: unknown): number =>
    estimateMessagesTokens([message as ModelMessage]),
};

// info 单条消息硬顶缩放系数：按最坏 CJK 口径（≈1.5 token/字）反推字符上限，保证截断后不再超窗
const SINGLE_MESSAGE_CHAR_FACTOR = 0.6;

// info 单条文本截断标记
const SINGLE_MESSAGE_TRUNCATED_MARKER = '\n…(truncated to fit context window)';

// info 截断文本到字符上限（超限追加标记）
function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  return `${text.slice(0, Math.max(0, maxChars))}${SINGLE_MESSAGE_TRUNCATED_MARKER}`;
}

// info 单条消息硬顶：超过 token 预算的消息截断文本内容（数组 content 仅截断文本 part）
function capOversizedMessage(message: ModelMessage, maxTokens: number): ModelMessage {
  if (estimateMessageTokens(message) <= maxTokens) {
    return message;
  }
  const maxChars = Math.max(1, Math.floor(maxTokens * SINGLE_MESSAGE_CHAR_FACTOR));
  if (typeof message.content === 'string') {
    return { ...message, content: truncateText(message.content, maxChars) } as ModelMessage;
  }
  if (Array.isArray(message.content)) {
    const content = message.content.map((part) => {
      if (part && typeof part === 'object' && 'type' in part) {
        const textPart = part as { type: string; text?: string; result?: unknown };
        if (textPart.type === 'text' && typeof textPart.text === 'string') {
          return { ...textPart, text: truncateText(textPart.text, maxChars) };
        }
        // info tool-result 正文为字符串时同样硬顶，防止单条工具结果独占窗口
        if (textPart.type === 'tool-result' && typeof textPart.result === 'string') {
          return { ...textPart, result: truncateText(textPart.result, maxChars) };
        }
      }
      return part;
    });
    return { ...message, content } as ModelMessage;
  }
  return message;
}

// info 裁剪前单条硬顶（返回可能已截断的消息列表与是否发生变化）
function capOversizedMessages(
  messages: ModelMessage[],
  maxTokens: number,
): { messages: ModelMessage[]; changed: boolean } {
  let changed = false;
  const capped = messages.map((message) => {
    const next = capOversizedMessage(message, maxTokens);
    if (next !== message) {
      changed = true;
    }
    return next;
  });
  return { messages: capped, changed };
}

// info 裁剪占位 user 文案（无 user 边界时兜底，与 messageRules 同文案）
const TRIM_PLACEHOLDER_USER = '(请继续)';

/**
 * 调整裁剪起点到合法 user 边界：跳过保留区最前的 assistant/tool 消息，
 * 直到第一条 user（system 前缀保留）；找不到 user 边界时插入占位 user，
 * 保证 provider 绝不收到 assistant/tool 首条。
 */
export function alignTrimStartToUserBoundary(messages: ModelMessage[]): ModelMessage[] {
  const firstNonSystem = messages.findIndex((message) => message.role !== 'system');
  if (firstNonSystem === -1 || messages[firstNonSystem].role === 'user') {
    return messages;
  }
  const userIndex = messages.findIndex(
    (message, index) => index > firstNonSystem && message.role === 'user',
  );
  if (userIndex === -1) {
    // info 无 user 边界：插入占位 user 兜底（绝不产出 assistant/tool 首条）
    const placeholder = { role: 'user', content: TRIM_PLACEHOLDER_USER } as ModelMessage;
    return [
      ...messages.slice(0, firstNonSystem),
      placeholder,
      ...messages.slice(firstNonSystem),
    ];
  }
  return [...messages.slice(0, firstNonSystem), ...messages.slice(userIndex)];
}

// info 裁剪上下文消息到指定 token 上限
// info 策略：保留最近的消息（按轮次），丢弃最旧的消息
// info 保证 tool-call/tool-result 配对完整（不拆散配对）
// info minKeepPairs: 期望保留的轮次数（超窗时不再强制保留，以窗口为硬上限）
// info 返回裁剪后的消息列表和裁剪统计
export function trimMessagesByTokens(
  messages: ModelMessage[],
  maxTokens: number,
  minKeepPairs: number = 3,
): { messages: ModelMessage[]; trimmedCount: number; estimatedTokens: number } {
  if (messages.length === 0) {
    return { messages: [], trimmedCount: 0, estimatedTokens: 0 };
  }

  // info 单条硬顶：单条超大消息先截断，避免一条结果独占整个窗口
  const capped = capOversizedMessages(messages, Math.max(1, maxTokens));
  const source = capped.messages;
  const totalTokens = estimateMessagesTokens(source);

  // info 未超出限制，无需裁剪（单条硬顶仍可能已缩小内容）
  if (totalTokens <= maxTokens) {
    const aligned = alignTrimStartToUserBoundary(source);
    return {
      messages: aligned,
      trimmedCount: 0,
      estimatedTokens: estimateMessagesTokens(aligned),
    };
  }

  const minKeepMessages = minKeepPairs * 2;

  // info 从后往前保留消息，直到超出 token 限制
  const kept: ModelMessage[] = [];
  let currentTokens = 0;

  for (let i = source.length - 1; i >= 0; i--) {
    const msg = source[i];
    const msgTokens = estimateMessageTokens(msg);

    // info 取出 tool-call/tool-result 配对关系
    const pairInfo = detectToolPairs(source, i);
    const pairTokens = pairInfo ? pairInfo.totalTokens : msgTokens;

    if (currentTokens + pairTokens > maxTokens) {
      // info 已保留至少一条即停止；超窗场景不再强制保留 minKeepMessages（以窗口为硬上限）
      break;
    }

    if (pairInfo) {
      // info 保留整个配对（tool-call 消息 + tool-result 消息）
      const pairMessages = source.slice(pairInfo.startIndex, i + 1);
      kept.unshift(...pairMessages);
      currentTokens += pairTokens;
      i = pairInfo.startIndex; // info 跳过配对中的消息
    } else {
      kept.unshift(msg);
      currentTokens += msgTokens;
    }
  }

  // info 未保留任何消息时保底最近一条（单条硬顶后必然可容纳）
  if (kept.length === 0) {
    kept.push(source[source.length - 1]);
  }

  // info 收敛到 user 边界；保留区不足 minKeep 时也接受（超窗优先）
  if (kept.length < minKeepMessages) {
    aiLogger.info(
      `[ContextCompressor] 超窗裁剪低于期望保留数: ${kept.length} < ${minKeepMessages}`,
    );
  }
  const aligned = alignTrimStartToUserBoundary(kept);
  const keptTokens = estimateMessagesTokens(aligned);
  const alignedTrimmedCount = messages.length - aligned.length;
  aiLogger.info(
    `[ContextCompressor] 消息裁剪完成: ${messages.length} → ${aligned.length} 条, ` +
      `${totalTokens} → ${keptTokens} tokens (trimmed=${alignedTrimmedCount})`,
  );

  return {
    messages: aligned,
    trimmedCount: alignedTrimmedCount,
    estimatedTokens: keptTokens,
  };
}

// info 检测 tool-call/tool-result 配对
// info 从给定位置向前查找 tool-call 消息（与 tool-result 配对）
// info 返回配对信息：起始索引、总 token 数
interface ToolPairInfo {
  startIndex: number;
  totalTokens: number;
}

function detectToolPairs(
  messages: ModelMessage[],
  toolResultIndex: number,
): ToolPairInfo | null {
  const msg = messages[toolResultIndex];
  if (!msg) return null;

  // info 检查是否为 tool 角色消息（包含 tool-result parts）
  if (msg.role !== 'tool') return null;

  // info 提取 tool-result 中的 toolCallId
  const toolCallIds = new Set<string>();
  if (Array.isArray(msg.content)) {
    for (const part of msg.content) {
      if (part && typeof part === 'object' && 'type' in part) {
        const p = part as { type: string; toolCallId?: string };
        if (p.type === 'tool-result' && p.toolCallId) {
          toolCallIds.add(p.toolCallId);
        }
      }
    }
  }

  if (toolCallIds.size === 0) return null;

  // info 向前查找对应的 tool-call 消息
  let totalTokens = estimateMessageTokens(msg);
  let startIndex = toolResultIndex;

  for (let i = toolResultIndex - 1; i >= 0; i--) {
    const prev = messages[i];
    if (prev.role !== 'assistant') continue;

    let hasToolCall = false;
    if (Array.isArray(prev.content)) {
      for (const part of prev.content) {
        if (part && typeof part === 'object' && 'type' in part) {
          const p = part as { type: string; toolCallId?: string };
          if (
            p.type === 'tool-call' &&
            p.toolCallId &&
            toolCallIds.has(p.toolCallId)
          ) {
            hasToolCall = true;
            break;
          }
        }
      }
    }

    if (hasToolCall) {
      totalTokens += estimateMessageTokens(prev);
      startIndex = i;
      return { startIndex, totalTokens };
    }
  }

  return null;
}

// ─── 上下文压缩决策 ───

// info 压缩决策配置
export interface CompressionConfig {
  // info 上下文窗口大小（token）
  contextWindow: number;
  // info 触发压缩的 token 占比阈值（可选，默认根据 contextWindow 自适应推算）
  triggerRatio?: number;
  // info 最少保留轮数（裁剪时）
  minKeepPairs?: number;
}

// info 默认压缩配置
const DEFAULT_COMPRESSION_CONFIG: Required<
  Omit<CompressionConfig, 'triggerRatio'>
> = {
  contextWindow: 32_000,
  minKeepPairs: 3,
};

// info 根据模型上下文窗口大小自适应计算 triggerRatio
// info 小窗口模型（≤ 32K）：用 0.65，留更多空间给输出
// info 中窗口模型（32K-128K）：用 0.75，标准比例
// info 大窗口模型（128K-512K）：用 0.82，充分利用上下文
// info 超大窗口模型（> 512K）：用 0.88，几乎不浪费 token 预算
// info 设计原则：窗口越大，模型越能充分利用上下文，预留比例可以越小
export function getAdaptiveTriggerRatio(contextWindow: number): number {
  if (contextWindow <= 32_000) {
    return 0.65;
  }
  if (contextWindow <= 128_000) {
    return 0.75;
  }
  if (contextWindow <= 512_000) {
    return 0.82;
  }
  return 0.88;
}

// info 压缩决策结果
export interface CompressionDecision {
  // info 是否需要摘要压缩（compact）
  shouldCompact: boolean;
  // info 是否需要裁剪
  shouldTrim: boolean;
  // info 裁剪后的 token 上限
  trimTargetTokens: number;
  // info 当前估算 token 数
  currentTokens: number;
  // info 实际使用的 triggerRatio（自适应推算结果）
  adaptiveRatio: number;
  // info 需要摘要压缩的消息范围
  compactRange?: {
    startIndex: number;
    endIndex: number;
  };
  // info 模型上下文窗口大小
  contextWindow: number;
}

// info 根据上下文窗口和当前消息量决定压缩策略
// info 策略：
// info   1. 先估算 token，若未超 compact 阈值（50%）则无需摘要压缩
// info   2. 若超 compact 阈值 → 触发摘要压缩（compactMessages）
// info   3. 若超 trim 阈值（adaptiveRatio）→ 触发 token 裁剪（trimMessagesByTokens）
export function decideCompression(
  messages: ModelMessage[],
  systemPrompt: string,
  userMessage: string,
  config: CompressionConfig,
): CompressionDecision {
  const cfg = { ...DEFAULT_COMPRESSION_CONFIG, ...config };
  // info 兜底非法 contextWindow（0/负数会导致 triggerTokens=0 全量裁剪）
  const effectiveWindow =
    cfg.contextWindow > 0 ? cfg.contextWindow : DEFAULT_COMPRESSION_CONFIG.contextWindow;
  // info 自适应 triggerRatio：优先使用显式指定的值，否则根据 contextWindow 自动推算
  const adaptiveRatio =
    config.triggerRatio ?? getAdaptiveTriggerRatio(effectiveWindow);
  const currentTokens = estimateRequestTokens(
    systemPrompt,
    messages,
    userMessage,
  );
  const triggerTokens = Math.floor(effectiveWindow * adaptiveRatio);

  // info compact 触发阈值：contextWindow 的 50%（比 trim 更早触发）
  const compactThreshold = Math.floor(effectiveWindow * 0.5);
  const shouldCompact = currentTokens > compactThreshold && messages.length > 6;

  // info compact 范围：摘要最早的 60% 消息（保留最近 40% 原文）
  let compactRange: { startIndex: number; endIndex: number } | undefined;
  if (shouldCompact) {
    const keepRecentCount = Math.max(4, Math.ceil(messages.length * 0.4));
    let compactEndIndex = messages.length - keepRecentCount - 1;
    if (compactEndIndex >= 1) {
      // info 合法切点：保留区必须从 user 边界开始，绝不产出 assistant/tool 首条。
      // info 向后推进切点到下一个 user（期间 tool-result 随所属配对一起纳入压缩范围），
      // info 找不到 user 边界时放弃本次摘要压缩（交由裁剪兜底）而非破坏消息结构。
      let boundary = compactEndIndex + 1;
      while (boundary < messages.length && messages[boundary].role !== 'user') {
        boundary += 1;
      }
      if (boundary < messages.length) {
        compactEndIndex = boundary - 1;
        compactRange = { startIndex: 0, endIndex: compactEndIndex };
      }
    }
  }

  return {
    shouldCompact: shouldCompact && compactRange !== undefined,
    shouldTrim: currentTokens > triggerTokens,
    trimTargetTokens: triggerTokens,
    currentTokens,
    adaptiveRatio,
    compactRange,
    contextWindow: effectiveWindow,
  };
}

// ─── 上下文摘要压缩（compact） ───

// info 摘要系统提示词 — 指导模型生成对话摘要
const SUMMARY_SYSTEM_PROMPT = `你是一个对话摘要助手。请将给定的对话历史总结为简洁但信息完整的摘要。
要求：
1. 保留所有关键事实、决策、用户意图
2. 保留所有工具调用的重要结果
3. 用简洁的叙述格式，不要用对话格式
4. 摘要长度不超过 1000 字
5. 如果对话中有代码或技术细节，保留关键部分`;

// info 构建 summary prompt — 将旧消息序列化为文本输入
function buildSummaryPrompt(messages: ModelMessage[]): string {
  const lines: string[] = ['请总结以下对话历史：\n'];

  for (const msg of messages) {
    const role = msg.role;
    let content = '';

    if (typeof msg.content === 'string') {
      content = msg.content;
    } else if (Array.isArray(msg.content)) {
      content = msg.content
        .map((part) => {
          if (typeof part === 'string') return part;
          if (part && typeof part === 'object' && 'type' in part) {
            const p = part as {
              type: string;
              text?: string;
              toolName?: string;
              args?: unknown;
              result?: unknown;
            };
            if (p.type === 'text' && p.text) return p.text;
            // info B-P1-3: 序列化工具调用/结果 part，此前被静默丢弃导致摘要丢失全部工具执行信息
            if (p.type === 'tool-call' && p.toolName) {
              const argsText = JSON.stringify(p.args ?? {}).slice(0, 500);
              return `[工具调用 ${p.toolName}: ${argsText}]`;
            }
            if (p.type === 'tool-result' && p.toolName) {
              const resultText = JSON.stringify(p.result ?? '').slice(0, 2000);
              return `[工具结果 ${p.toolName}: ${resultText}]`;
            }
          }
          return '';
        })
        .filter((line) => line.length > 0)
        .join('\n');
    }

    lines.push(`[${role}]: ${content}`);
  }

  return lines.join('\n');
}

// info 摘要压缩消息 — 将旧消息范围压缩为单条摘要消息
// info 使用模型生成对话摘要，替换原始消息
export async function compactMessages(
  messages: ModelMessage[],
  range: { startIndex: number; endIndex: number },
  model: LanguageModelV3,
): Promise<ModelMessage> {
  // info 提取需要摘要的旧消息
  const oldMessages = messages.slice(range.startIndex, range.endIndex + 1);

  // info 构建 summary prompt
  const summaryPrompt = buildSummaryPrompt(oldMessages);

  // info 调用模型生成摘要（非流式；确定性输出 temp 0 + 60s 超时防挂起，摘要请求参数）
  const result = await generateText({
    model,
    system: SUMMARY_SYSTEM_PROMPT,
    prompt: summaryPrompt,
    maxOutputTokens: 2000,
    temperature: 0,
    abortSignal: AbortSignal.timeout(60_000),
  });

  // info 返回摘要消息
  return {
    role: 'system',
    content: `[对话摘要]\n${result.text}`,
  } as ModelMessage;
}

// info 执行摘要压缩 — 替换旧消息为摘要，保留最近消息
export function applyCompaction(
  messages: ModelMessage[],
  range: { startIndex: number; endIndex: number },
  summaryMessage: ModelMessage,
): ModelMessage[] {
  // info 用摘要消息替换 [0..endIndex] 范围，保留 (endIndex..end] 消息
  const recentMessages = messages.slice(range.endIndex + 1);
  return [summaryMessage, ...recentMessages];
}
