// info Claude Agent SDK 流式适配器
// info 将 SDK 流消息（SDKMessage）转换为 UIMessageChunk 格式
// info 支持文本/推理/工具调用/任务事件/压缩事件/usage 提取/截断恢复

import type { UIMessageChunk } from 'ai';
import type {
  SDKMessage,
  SDKAssistantMessage,
  SDKPartialAssistantMessage,
  SDKUserMessage,
  SDKResultMessage,
  SDKStatusMessage,
  SDKToolUseSummaryMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { aiLogger } from '../../../logger';

const logger = aiLogger;

// info 截断错误检测的最小文本长度（低于此长度不认为是截断）
const MIN_TRUNCATION_LENGTH = 512;

// info 工具输入最大大小（1MB），超过则丢弃并记录错误
const MAX_TOOL_INPUT_SIZE = 1_048_576;

// info 截断错误的特征关键字列表
const TRUNCATION_INDICATORS = [
  'unexpected end of json input',
  'unexpected end of input',
  'unexpected end of string',
  'unexpected eof',
  'end of file',
  'unterminated string',
  'unterminated string constant',
];

// info SDK result usage 类型（从 result 消息提取）
interface SdkUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}

// info 转换后的 usage 元数据（兼容 UIMessageChunk 的 message-metadata 格式）
export interface ConvertedUsage {
  // info 总输入 token（含缓存）
  promptTokens: number;
  // info 总输出 token
  completionTokens: number;
  // info 推理 token（如模型支持）
  reasoningTokens?: number;
  // info 未缓存输入 token
  noCacheTokens?: number;
  // info 缓存命中读取 token
  cacheReadTokens?: number;
  // info 缓存写入 token
  cacheWriteTokens?: number;
}

// info 流式适配器选项
export interface StreamAdapterOptions {
  // info 会话 ID，用于日志追踪
  sessionId?: string;
}

// info 块回调
export type ChunkCallback = (chunk: UIMessageChunk) => void;

// info 将 SDK usage 转换为兼容 message-metadata 的格式
// info 分离 cacheRead / cacheWrite / noCache 三类输入 token
export function convertClaudeCodeUsage(usage: SdkUsage): ConvertedUsage {
  // info 提取各类 token（缺省为 0）
  const inputTokens = usage.input_tokens ?? 0;
  const outputTokens = usage.output_tokens ?? 0;
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  const cacheRead = usage.cache_read_input_tokens ?? 0;

  return {
    promptTokens: inputTokens + cacheWrite + cacheRead,
    completionTokens: outputTokens,
    noCacheTokens: inputTokens,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
  };

}

// info 将 SDK result subtype / stopReason 映射为 UIMessageChunk finishReason
// info success → stop, error_max_turns → length, error_during_execution → error
export function mapClaudeCodeFinishReason(subtype?: string, stopReason?: string | null): string {
  // info 优先使用 stopReason（更精确）
  if (stopReason != null) {
    switch (stopReason) {
      case 'end_turn':
        return 'stop';
      case 'max_tokens':
        return 'length';
      case 'stop_sequence':
        return 'stop';
      case 'tool_use':
        return 'tool-calls';
    }
  }

  // info 回退到 subtype
  switch (subtype) {
    case 'success':
      return 'stop';
    case 'error_max_turns':
      return 'length';
    case 'error_during_execution':
      return 'error';
    case undefined:
      return 'stop';
    default:
      return 'other';
  }

}

// info 判断错误是否为截断引起的 JSON 解析错误
// info 仅当错误为 SyntaxError 且缓冲文本足够长时返回 true
export function isClaudeCodeTruncationError(error: unknown, bufferedText: string): boolean {
  const err = error as { name?: string; message?: string } | null;
  // info 检查是否为 SyntaxError
  const isSyntaxError =
    error instanceof SyntaxError ||
    (typeof err?.name === 'string' && err.name.toLowerCase() === 'syntaxerror');

  if (!isSyntaxError || !bufferedText) {
    return false;
  }

  // info 检查错误消息是否包含截断特征
  const message = typeof err?.message === 'string' ? err.message.toLowerCase() : '';
  if (!TRUNCATION_INDICATORS.some((indicator) => message.includes(indicator))) {
    return false;
  }

  // info 缓冲文本必须足够长才认为是截断（而非格式错误）
  return bufferedText.length >= MIN_TRUNCATION_LENGTH;

}

// info 判断工具名是否为子代理工具（Task / Agent）
export function isSubagentToolName(toolName: string): boolean {
  return toolName === 'Task' || toolName === 'Agent';

}

// info 流式适配器类
// info 将 SDK 的 SDKMessage 流转换为 UIMessageChunk 流
export class ClaudeCodeStreamAdapter {
  private readonly options: StreamAdapterOptions;
  private textBlockId = 'claude_text';
  private reasoningBlockId = 'claude_reasoning';
  private isInReasoning = false;
  private isInText = false;
  private sid: string;
  // info 累积的文本内容（用于截断恢复判断）
  private accumulatedText = '';
  // info 最近一次 result 的 session_id（用于 resume）
  private lastSessionId: string | undefined;

  constructor(options?: StreamAdapterOptions) {
    this.options = options ?? {};
    this.sid = options?.sessionId ?? 'unknown';
  }

  // info 处理单条 SDK 消息，生成 UIMessageChunk 列表
  processMessage(message: SDKMessage, onChunk: ChunkCallback): void {
    switch (message.type) {
      case 'assistant':
        this.processAssistantMessage(message, onChunk);
        break;
      case 'stream_event':
        this.processPartialMessage(message, onChunk);
        break;
      case 'user':
        this.processUserMessage(message, onChunk);
        break;
      case 'result':
        this.processResultMessage(message, onChunk);
        break;
      case 'system':
        this.processSystemMessage(message, onChunk);
        break;
      case 'tool_use_summary':
        this.processToolUseSummary(message, onChunk);
        break;
      default:
        // info 忽略其他类型的消息
        break;
    }
  }

  // info 处理 assistant 消息（完整消息块）
  private processAssistantMessage(message: SDKAssistantMessage, onChunk: ChunkCallback): void {
    const { message: betaMessage } = message;

    if (!betaMessage?.content) {
      return;
    }

    for (const block of betaMessage.content) {
      if (block.type === 'text') {
        // info 文本块
        if (!this.isInText) {
          this.isInText = true;
          onChunk({
            type: 'text-start',
            id: this.textBlockId,
          } as UIMessageChunk);
        }
        if (block.text) {
          // info 累积文本内容（用于截断恢复判断）
          this.accumulatedText += block.text;
          onChunk({
            type: 'text-delta',
            id: this.textBlockId,
            delta: block.text,
          } as UIMessageChunk);
        }
        onChunk({
          type: 'text-end',
          id: this.textBlockId,
        } as UIMessageChunk);
        this.isInText = false;
      } else if (block.type === 'thinking') {
        // info 推理/思考块
        if (!this.isInReasoning) {
          this.isInReasoning = true;
          onChunk({
            type: 'reasoning-start',
            id: this.reasoningBlockId,
          } as UIMessageChunk);
        }
        if ('thinking' in block && typeof (block as { thinking: string }).thinking === 'string') {
          onChunk({
            type: 'reasoning-delta',
            id: this.reasoningBlockId,
            delta: (block as { thinking: string }).thinking,
          } as UIMessageChunk);
        }
        // info 如果 thinking 块包含 signature，标记推理结束
        if ('signature' in block) {
          onChunk({
            type: 'reasoning-end',
            id: this.reasoningBlockId,
          } as UIMessageChunk);
          this.isInReasoning = false;
        }
      } else if (block.type === 'tool_use') {
        // info 工具调用块
        // info 序列化工具输入并检查大小限制
        const inputJson = JSON.stringify(block.input);
        if (inputJson.length > MAX_TOOL_INPUT_SIZE) {
          logger.error('[ClaudeCodeStreamAdapter] 工具输入超过大小限制', {
            toolName: block.name,
            inputSize: inputJson.length,
            maxSize: MAX_TOOL_INPUT_SIZE,
          });
          // info 超限时发送错误块而非丢弃
          onChunk({
            type: 'error',
            id: this.textBlockId,
            error: {
              name: 'ToolInputTooLarge',
              message: `工具 ${block.name} 输入超过 ${MAX_TOOL_INPUT_SIZE} 字节限制`,
              stack: undefined,
            },
          } as unknown as UIMessageChunk);
        } else {
          onChunk({
            type: 'tool-call-begin',
            id: block.id ?? `tool_${Date.now()}`,
            toolName: block.name,
            args: inputJson,
          } as unknown as UIMessageChunk);
        }
      }
    }

    // info 如果消息有错误，发送错误块
    if (message.error) {
      onChunk({
        type: 'error',
        id: this.textBlockId,
        error: {
          name: 'SDKError',
          message: message.error,
          stack: undefined,
        },
      } as unknown as UIMessageChunk);
    }
  }

  // info 处理部分消息（流式事件）
  private processPartialMessage(message: SDKPartialAssistantMessage, onChunk: ChunkCallback): void {
    const event = message.event;

    if (!event) {
      return;
    }

    try {
      switch (event.type) {
        case 'content_block_start': {
          const block = event.content_block;
          if (block.type === 'text') {
            this.isInText = true;
            this.textBlockId = `claude_text_${event.index ?? 0}`;
            onChunk({
              type: 'text-start',
              id: this.textBlockId,
            } as UIMessageChunk);
          } else if (block.type === 'thinking') {
            this.isInReasoning = true;
            this.reasoningBlockId = `claude_reasoning_${event.index ?? 0}`;
            onChunk({
              type: 'reasoning-start',
              id: this.reasoningBlockId,
            } as UIMessageChunk);
          } else if (block.type === 'tool_use') {
            onChunk({
              type: 'tool-call-begin',
              id: block.id ?? `tool_${event.index ?? Date.now()}`,
              toolName: block.name,
              args: JSON.stringify(block.input),
            } as unknown as UIMessageChunk);
          }
          break;
        }

        case 'content_block_delta': {
          const delta = event.delta;
          if (delta.type === 'text_delta') {
            // info 累积流式文本（用于截断恢复判断）
            this.accumulatedText += delta.text;
            onChunk({
              type: 'text-delta',
              id: this.textBlockId,
              delta: delta.text,
            } as UIMessageChunk);
          } else if (delta.type === 'thinking_delta') {
            onChunk({
              type: 'reasoning-delta',
              id: this.reasoningBlockId,
              delta: delta.thinking,
            } as UIMessageChunk);
          } else if (delta.type === 'signature_delta') {
            // info signature delta 标记推理结束
            onChunk({
              type: 'reasoning-end',
              id: this.reasoningBlockId,
            } as UIMessageChunk);
            this.isInReasoning = false;
          } else if (delta.type === 'input_json_delta') {
            // info 工具调用参数增量
            onChunk({
              type: 'tool-call-delta',
              id: `tool_${event.index ?? Date.now()}`,
              delta: delta.partial_json,
            } as unknown as UIMessageChunk);
          }
          break;
        }

        case 'content_block_stop': {
          if (this.isInText) {
            onChunk({
              type: 'text-end',
              id: this.textBlockId,
            } as UIMessageChunk);
            this.isInText = false;
          }
          if (this.isInReasoning) {
            onChunk({
              type: 'reasoning-end',
              id: this.reasoningBlockId,
            } as UIMessageChunk);
            this.isInReasoning = false;
          }
          break;
        }

        case 'message_delta': {
          // info 消息级别的 delta（如 stop_reason、usage 等）
          if (this.isInText) {
            onChunk({
              type: 'text-end',
              id: this.textBlockId,
            } as UIMessageChunk);
            this.isInText = false;
          }
          if (this.isInReasoning) {
            onChunk({
              type: 'reasoning-end',
              id: this.reasoningBlockId,
            } as UIMessageChunk);
            this.isInReasoning = false;
          }
          break;
        }

        case 'message_start':
        case 'message_stop':
          // info 忽略生命周期事件
          break;

        default:
          // info 未知事件类型，忽略
          break;
      }
    } catch (error) {
      logger.error('[ClaudeCodeStreamAdapter] 处理流式事件失败', {
        eventType: event.type,
        error,
      });
    }
  }

  // info 处理 user 消息
  private processUserMessage(_message: SDKUserMessage, _onChunk: ChunkCallback): void {
    // info 用户消息通常不需要转换为 UI 块
    // info 在对话上下文中，用户消息已由调用方处理
  }

  // info 处理 result 消息
  // info 提取 usage 元数据并精确映射 finishReason
  private processResultMessage(message: SDKResultMessage, onChunk: ChunkCallback): void {
    // info 记录 session_id（用于 resume 续接）
    const msgRecord = message as unknown as Record<string, unknown>;
    if (typeof msgRecord.session_id === 'string') {
      this.lastSessionId = msgRecord.session_id;
    }

    // info 确保所有活动块已关闭
    if (this.isInText) {
      onChunk({
        type: 'text-end',
        id: this.textBlockId,
      } as UIMessageChunk);
      this.isInText = false;
    }
    if (this.isInReasoning) {
      onChunk({
        type: 'reasoning-end',
        id: this.reasoningBlockId,
      } as UIMessageChunk);
      this.isInReasoning = false;
    }

    // info 提取 usage 元数据并发送 message-metadata 块
    const usage = msgRecord.usage as SdkUsage | undefined;
    if (usage) {
      const converted = convertClaudeCodeUsage(usage);
      onChunk({
        type: 'message-metadata',
        id: this.textBlockId,
        messageMetadata: {
          promptTokens: converted.promptTokens,
          completionTokens: converted.completionTokens,
          ...(converted.cacheReadTokens !== undefined ? { cacheReadTokens: converted.cacheReadTokens } : {}),
          ...(converted.cacheWriteTokens !== undefined ? { cacheWriteTokens: converted.cacheWriteTokens } : {}),
          ...(converted.noCacheTokens !== undefined ? { noCacheTokens: converted.noCacheTokens } : {}),
        },
      } as unknown as UIMessageChunk);
    }

    if (message.subtype === 'success') {
      // info 使用精确的 finishReason 映射（优先 stopReason）
      const stopReason = msgRecord.stop_reason as string | null | undefined;
      const finishReason = mapClaudeCodeFinishReason(message.subtype, stopReason);
      onChunk({
        type: 'finish',
        id: this.textBlockId,
        finishReason,
      } as unknown as UIMessageChunk);
    } else {
      // info 错误结果
      onChunk({
        type: 'error',
        id: this.textBlockId,
        error: {
          name: 'QueryError',
          message: message.errors?.join('; ') ?? 'Query failed',
          stack: undefined,
        },
      } as unknown as UIMessageChunk);
    }
  }

  // info 处理 system 消息（含压缩事件）
  private processSystemMessage(message: SDKStatusMessage | SDKMessage, onChunk: ChunkCallback): void {
    const msg = message as Record<string, unknown>;
    if (msg.subtype === 'status') {
      const statusMsg = message as SDKStatusMessage;
      onChunk({
        type: 'status',
        id: this.textBlockId,
        status: statusMsg.status,
      } as unknown as UIMessageChunk);
      return;
    }

    // info 压缩事件处理：compact_boundary 表示上下文压缩完成
    if (msg.subtype === 'compact_boundary') {
      logger.info('[ClaudeCodeStreamAdapter] 上下文压缩完成（compact_boundary）', {
        sessionId: this.sid,
      });
      // info 发送状态通知，让 UI 可以更新上下文窗口显示
      onChunk({
        type: 'status',
        id: this.textBlockId,
        status: 'context-compacted',
      } as unknown as UIMessageChunk);
      return;
    }

    // info init 子类型：记录会话初始化
    if (msg.subtype === 'init') {
      logger.info('[ClaudeCodeStreamAdapter] SDK 会话已初始化', {
        sessionId: this.sid,
      });
    }
  }

  // info 处理 tool_use_summary 消息
  private processToolUseSummary(message: SDKToolUseSummaryMessage, onChunk: ChunkCallback): void {
    onChunk({
      type: 'tool-result',
      id: `summary_${Date.now()}`,
      toolName: 'tool_use_summary',
      result: message.summary,
    } as unknown as UIMessageChunk);
  }

  // info 获取最近一次 result 的 session_id（用于 resume 续接）
  getLastSessionId(): string | undefined {
    return this.lastSessionId;

  }

  // info 获取累积的文本内容（用于截断恢复判断）
  getAccumulatedText(): string {
    return this.accumulatedText;

  }

  // info 处理截断错误
  // info 当查询循环遇到 JSON 解析错误时，判断是否为输出截断导致
  // info 返回 true 表示已处理（发送已累积的文本并优雅结束）
  handleTruncationError(error: unknown, onChunk: ChunkCallback): boolean {
    if (!isClaudeCodeTruncationError(error, this.accumulatedText)) {
      return false;
    }

    logger.warn('[ClaudeCodeStreamAdapter] 检测到输出截断，发送已累积文本', {
      sessionId: this.sid,
      textLength: this.accumulatedText.length,
    });

    // info 关闭可能未关闭的文本块
    if (this.isInText) {
      onChunk({
        type: 'text-end',
        id: this.textBlockId,
      } as UIMessageChunk);
      this.isInText = false;
    }

    // info 关闭可能未关闭的推理块
    if (this.isInReasoning) {
      onChunk({
        type: 'reasoning-end',
        id: this.reasoningBlockId,
      } as UIMessageChunk);
      this.isInReasoning = false;
    }

    // info 发送 length 类型的 finish（输出达到长度限制）
    onChunk({
      type: 'finish',
      id: this.textBlockId,
      finishReason: 'length',
    } as unknown as UIMessageChunk);

    return true;
  }

  // info 重置内部状态
  reset(): void {
    this.isInReasoning = false;
    this.isInText = false;
    this.textBlockId = 'claude_text';
    this.reasoningBlockId = 'claude_reasoning';
    this.accumulatedText = '';
    this.lastSessionId = undefined;
  }
}

// info 将 SDK 消息流转换为 UIMessageChunk 迭代器
// info 作为 AsyncGenerator，方便与 SDK 的 query() AsyncGenerator 集成
export async function* convertSdkStreamToChunks(
  sdkStream: AsyncGenerator<SDKMessage, void, undefined>,
  adapter: ClaudeCodeStreamAdapter,
): AsyncGenerator<UIMessageChunk, void, undefined> {
  try {
    for await (const message of sdkStream) {
      const chunks: UIMessageChunk[] = [];
      adapter.processMessage(message, (chunk) => {
        chunks.push(chunk);
      });
      for (const chunk of chunks) {
        yield chunk;
      }
    }
  } finally {
    adapter.reset();
  }
}