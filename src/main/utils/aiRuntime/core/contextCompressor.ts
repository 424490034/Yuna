import type { ModelMessage } from 'ai';
import { aiLogger } from '../../logger';

// ─── Token 估算 ───

// info 按字符数/2 估算 token 数（中英文混合场景下的粗糙近似）
// info 中文 1 字符 ≈ 1-2 token，英文 1 字符 ≈ 0.25 token，取 0.5 作为折中
export function estimateTokens(text: string): number {
  let count = 0;
  let chineseChars = 0;
  let otherChars = 0;

  for (const ch of text) {
    const code = ch.charCodeAt(0);
    // info 中文字符范围（含 CJK 扩展）：约 1.5 token/字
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
  count = Math.ceil(chineseChars * 1.5 + otherChars * 0.3);
  return Math.max(1, count);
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
        };
        // info text part
        if (p.type === 'text' && p.text) {
          total += estimateTokens(p.text);
        }
        // info image part（base64 折算 token）
        else if (p.type === 'image' && p.url) {
          // info 图片按视觉 token 估算：一般 85-170 token/图，取 100
          total += 100;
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

// info 裁剪上下文消息到指定 token 上限
// info 策略：保留最近的消息（按轮次），丢弃最旧的消息
// info 保证 tool-call/tool-result 配对完整（不拆散配对）
// info minKeepPairs: 最少保留的轮次数（每轮 = user + assistant 或 assistant + tool）
// info 返回裁剪后的消息列表和裁剪统计
export function trimMessagesByTokens(
  messages: ModelMessage[],
  maxTokens: number,
  minKeepPairs: number = 3,
): { messages: ModelMessage[]; trimmedCount: number; estimatedTokens: number } {
  if (messages.length === 0) {
    return { messages: [], trimmedCount: 0, estimatedTokens: 0 };
  }

  const totalTokens = estimateMessagesTokens(messages);

  // info 未超出限制，无需裁剪
  if (totalTokens <= maxTokens) {
    return { messages, trimmedCount: 0, estimatedTokens: totalTokens };
  }

  const minKeepMessages = minKeepPairs * 2;
  // info 如果消息数已经很少，裁剪没有意义
  if (messages.length <= minKeepMessages) {
    aiLogger.info(
      `[ContextCompressor] 消息数过少 (${messages.length} <= ${minKeepMessages})，跳过裁剪`,
    );
    return { messages, trimmedCount: 0, estimatedTokens: totalTokens };
  }

  // info 从后往前保留消息，直到超出 token 限制
  const kept: ModelMessage[] = [];
  let currentTokens = 0;
  let trimmedCount = 0;

  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    const msgTokens = estimateMessageTokens(msg);

    // info 取出 tool-call/tool-result 配对关系
    const pairInfo = detectToolPairs(messages, i);
    const pairTokens = pairInfo ? pairInfo.totalTokens : msgTokens;

    if (currentTokens + pairTokens > maxTokens) {
      // info 如果已经保留足够的最小消息数，则停止
      if (kept.length >= minKeepMessages) {
        trimmedCount = i + 1;
        break;
      }
      // info 不够最小消息数时，强制保留（即使超出 token 限制）
      // info 从当前位置往前逐个保留到 minKeepMessages
      aiLogger.info(
        `[ContextCompressor] 超出 token 限制但消息数不足最小保留数，强制保留`,
      );
      trimmedCount = Math.max(0, messages.length - minKeepMessages);
      break;
    }

    if (pairInfo) {
      // info 保留整个配对（tool-call 消息 + tool-result 消息）
      const pairMessages = messages.slice(pairInfo.startIndex, i + 1);
      kept.unshift(...pairMessages);
      currentTokens += pairTokens;
      i = pairInfo.startIndex; // info 跳过配对中的消息
    } else {
      kept.unshift(msg);
      currentTokens += msgTokens;
    }
  }

  // info 确保至少保留 minKeepMessages 条
  if (kept.length < minKeepMessages && messages.length > minKeepMessages) {
    const startIndex = Math.max(0, messages.length - minKeepMessages);
    const fallback = messages.slice(startIndex);
    const fallbackTokens = estimateMessagesTokens(fallback);
    aiLogger.info(
      `[ContextCompressor] 裁剪后不足最小保留数，使用 fallback: ${fallback.length} 条`,
    );
    return {
      messages: fallback,
      trimmedCount: messages.length - fallback.length,
      estimatedTokens: fallbackTokens,
    };
  }

  const keptTokens = estimateMessagesTokens(kept);
  aiLogger.info(
    `[ContextCompressor] 消息裁剪完成: ${messages.length} → ${kept.length} 条, ` +
      `${totalTokens} → ${keptTokens} tokens (trimmed=${trimmedCount})`,
  );

  return {
    messages: kept,
    trimmedCount,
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
  // info 是否需要裁剪
  shouldTrim: boolean;
  // info 裁剪后的 token 上限
  trimTargetTokens: number;
  // info 当前估算 token 数
  currentTokens: number;
  // info 实际使用的 triggerRatio（自适应推算结果）
  adaptiveRatio: number;
}

// info 根据上下文窗口和当前消息量决定压缩策略
// info 策略：
// info   1. 先估算 token，若未超阈值则无需处理
// info   2. 若超阈值 → 触发 token 裁剪（trimMessagesByTokens）
// info 备注：compact（对话摘要压缩）功能未实现，预留接口供后续扩展
export function decideCompression(
  messages: ModelMessage[],
  systemPrompt: string,
  userMessage: string,
  config: CompressionConfig,
): CompressionDecision {
  const cfg = { ...DEFAULT_COMPRESSION_CONFIG, ...config };
  // info 自适应 triggerRatio：优先使用显式指定的值，否则根据 contextWindow 自动推算
  const adaptiveRatio =
    config.triggerRatio ?? getAdaptiveTriggerRatio(cfg.contextWindow);
  const currentTokens = estimateRequestTokens(
    systemPrompt,
    messages,
    userMessage,
  );
  const triggerTokens = Math.floor(cfg.contextWindow * adaptiveRatio);

  return {
    shouldTrim: currentTokens > triggerTokens,
    trimTargetTokens: triggerTokens,
    currentTokens,
    adaptiveRatio,
  };
}
