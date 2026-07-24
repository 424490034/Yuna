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
  // info 推理 token（如模型支持）
  reasoning_tokens?: number;
  // info 输入 token 明细（按缓存状态拆分）
  input_tokens_detail?: {
    text_tokens?: number;
    image_tokens?: number;
    cached_tokens?: number;
  };
}

// info 工具结果内容块类型（SDK 扩展的 tool_result 变体）
interface ToolResultContentBlock {
  type: 'tool_result';
  tool_use_id: string;
  content: Array<{ type: 'text'; text: string } | { type: 'resource'; resource: Record<string, unknown> }>;
  is_error?: boolean;
}

// info MCP 工具结果变体
interface McpToolResultContent {
  type: 'mcp_tool_result';
  server_name: string;
  tool_name: string;
  content: Array<{ type: 'text'; text: string }>;
  is_error?: boolean;
}

// info 网页搜索工具结果变体
interface WebSearchToolResultContent {
  type: 'web_search_tool_result';
  query: string;
  results: Array<{ title: string; url: string; snippet: string }>;
  total_results?: number;
}

// info 任务事件消息（task_started / task_progress / task_completed）
interface TaskEventMessage {
  type: 'task_event';
  subtype: 'task_started' | 'task_progress' | 'task_completed';
  taskId?: string;
  taskName?: string;
  progress?: number;
  total?: number;
  status?: string;
  result?: string;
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

// info 工具状态类型
export interface ToolState {
  toolCallId: string;
  toolName: string;
  serverName?: string;
  status: 'pending' | 'running' | 'completed' | 'error';
  input: string;
  accumulatedInput: string;
  output?: string;
  parentToolCallId?: string;
  parentToolName?: string;
  startTime: number;
  endTime?: number;
  isError?: boolean;
  subAgentId?: string;
}

// info 流式适配器选项
export interface StreamAdapterOptions {
  // info 会话 ID，用于日志追踪
  sessionId?: string;
  // info MCP 工具元数据映射（fullToolName → { name, description }）
  // info 用于在日志和 UI 中显示友好的工具名称
  mcpToolMetadata?: Map<string, { name: string; description: string }>;
}

// info Claude Code 流式适配器选项（带完整参数）
// info 扩展 StreamAdapterOptions，提供更严格的类型约束
export interface ClaudeCodeStreamAdapterOptions {
  sessionId: string;
  mcpToolMetadata?: Map<string, { name: string; description: string }>;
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
    reasoningTokens: usage.reasoning_tokens ?? 0,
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
  // info 块回调引用（用于驱动复用场景）
  private chunkCallback: ChunkCallback | null = null;

  // info MCP 工具元数据映射（fullToolName → { name, description }）
  // info 用于在日志和 UI 中显示友好的工具名称
  private mcpToolMetadata: Map<string, { name: string; description: string }>;

  // info 工具状态 Map（toolCallId → ToolState）
  private toolStates: Map<string, ToolState> = new Map();

  // info 多索引 Map
  // info 按工具名称索引
  private toolStatesByName: Map<string, Set<string>> = new Map();
  // info 按父工具调用 ID 索引
  private toolStatesByParent: Map<string, Set<string>> = new Map();

  // info 事件索引到工具调用 ID 的映射（用于流式事件关联）
  private toolCallIdByIndex: Map<number, string> = new Map();

  constructor(options?: StreamAdapterOptions) {
    this.options = options ?? {};
    this.sid = options?.sessionId ?? 'unknown';
    this.mcpToolMetadata = options?.mcpToolMetadata ?? new Map();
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
        // info 尝试处理未知消息类型（task_event, tool_result 变体等）
        this.tryProcessUnknownMessage(message, onChunk);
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
        const toolCallId = block.id ?? `tool_${Date.now()}`;
        const inputJson = JSON.stringify(block.input);

        // info 创建工具状态
        // info 解析 MCP 服务器名称
        const normalizedName = this.normalizeMcpToolName(block.name);
        this.addToolState({
          toolCallId,
          toolName: normalizedName.toolName,
          serverName: normalizedName.serverName || undefined,
          status: 'pending',
          input: inputJson,
          accumulatedInput: inputJson,
          startTime: Date.now(),
        });

        // info 序列化工具输入并检查大小限制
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
            id: toolCallId,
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
            const toolCallId = block.id ?? `tool_${event.index ?? Date.now()}`;
            // info 记录事件索引到工具调用 ID 的映射
            if (event.index !== undefined) {
              this.toolCallIdByIndex.set(event.index, toolCallId);
            }
            // info 创建工具状态
            const normalizedName = this.normalizeMcpToolName(block.name);
            this.addToolState({
              toolCallId,
              toolName: normalizedName.toolName,
              serverName: normalizedName.serverName || undefined,
              status: 'pending',
              input: JSON.stringify(block.input),
              accumulatedInput: JSON.stringify(block.input),
              startTime: Date.now(),
            });
            onChunk({
              type: 'tool-call-begin',
              id: toolCallId,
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
            // info 累积工具输入
            const toolCallId = this.toolCallIdByIndex.get(event.index);
            if (toolCallId) {
              const state = this.toolStates.get(toolCallId);
              if (state) {
                state.accumulatedInput += delta.partial_json ?? '';
                state.input = state.accumulatedInput;
              }
            }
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
          // info 更新工具状态为运行中（输入已接收完毕，等待结果）
          const toolCallId = this.toolCallIdByIndex.get(event.index);
          if (toolCallId) {
            const state = this.toolStates.get(toolCallId);
            if (state && state.status === 'pending') {
              state.status = 'running';
            }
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

  // info 处理 user 消息（完整用户消息，非流式）
  private processUserMessage(message: SDKUserMessage, onChunk: ChunkCallback): void {
    // info SDKUserMessage 的 content 可能在 message.message?.content 或 message.content
    const msg = message as unknown as { message?: { content?: unknown }; content?: unknown };
    const rawContent = msg.message?.content ?? msg.content;
    if (!rawContent || !Array.isArray(rawContent)) {
      return;
    }

    for (const block of rawContent) {
      if (block.type === 'text') {
        onChunk({
          type: 'text-delta',
          delta: block.text ?? '',
        } as UIMessageChunk);
      } else if (block.type === 'image' || block.type === 'image_url') {
        onChunk({
          type: 'image',
          data: block,
        } as unknown as UIMessageChunk);
      }
    }
  }

  // info 获取工具使用元数据
  private getToolUseMetadata(
    toolName: string,
    toolInput: Record<string, unknown>,
  ): { name: string; input: Record<string, unknown> } | undefined {
    if (!toolName) {
      return undefined;
    }
    return {
      name: toolName,
      input: toolInput,
    };
  }

  // info 合并 MCP 工具显示元数据
  private mergeToolDisplayMetadata(
    toolName: string,
    metadata?: Record<string, { serverId: string; serverName: string; name: string; description: string }>,
  ): { toolName: string; serverName?: string; description?: string } {
    if (!metadata || !toolName) {
      return { toolName };
    }
    const entry = metadata[toolName];
    if (!entry) {
      return { toolName };
    }
    return {
      toolName: entry.name,
      serverName: entry.serverName,
      description: entry.description,
    };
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

  // info 处理 system 消息（含压缩事件、steer 边界、thinking_tokens 等）
  private processSystemMessage(message: SDKStatusMessage | SDKMessage, onChunk: ChunkCallback): void {
    const msg = message as Record<string, unknown>;

    // info 压缩事件处理：compacting 状态表示上下文压缩已开始
    if (msg.subtype === 'status' && (msg as Record<string, unknown>).status === 'compacting') {
      logger.info('[ClaudeCodeStreamAdapter] 上下文压缩已开始（compacting）', {
        sessionId: this.sid,
      });
      onChunk({
        type: 'status',
        id: this.textBlockId,
        status: 'compacting',
      } as unknown as UIMessageChunk);
      return;
    }

    // info 压缩事件处理：compact_result 表示压缩完成或失败
    if (msg.subtype === 'status' && (msg as Record<string, unknown>).compact_result !== undefined) {
      const compactResult = (msg as Record<string, unknown>).compact_result as string;
      const compactError = (msg as Record<string, unknown>).compact_error as string | undefined;

      if (compactResult === 'failed' || compactError) {
        logger.warn('[ClaudeCodeStreamAdapter] 上下文压缩失败', {
          sessionId: this.sid,
          error: compactError ?? '未知错误',
        });
        onChunk({
          type: 'status',
          id: this.textBlockId,
          status: 'compaction-error',
          data: { error: compactError ?? 'Compaction failed' },
        } as unknown as UIMessageChunk);
      } else if (compactResult === 'success') {
        logger.info('[ClaudeCodeStreamAdapter] 上下文压缩完成', {
          sessionId: this.sid,
        });
        onChunk({
          type: 'status',
          id: this.textBlockId,
          status: 'compaction-complete',
        } as unknown as UIMessageChunk);
      }
      return;
    }

    if (msg.subtype === 'status') {
      const statusMsg = message as SDKStatusMessage;
      onChunk({
        type: 'status',
        id: this.textBlockId,
        status: statusMsg.status,
      } as unknown as UIMessageChunk);
      return;
    }

    // info 压缩事件处理：compact_boundary 表示上下文压缩完成（含锚点数据）
    if (msg.subtype === 'compact_boundary') {
      const compactMetadata = (msg as Record<string, unknown>).compact_metadata as Record<string, unknown> | undefined;
      const trigger = compactMetadata?.trigger as string | undefined;
      const preTokens = compactMetadata?.pre_tokens as number | undefined;
      const postTokens = compactMetadata?.post_tokens as number | undefined;
      const durationMs = compactMetadata?.duration_ms as number | undefined;

      logger.info('[ClaudeCodeStreamAdapter] 上下文压缩完成（compact_boundary）', {
        sessionId: this.sid,
        trigger,
        preTokens,
        postTokens,
        durationMs,
      });

      // info 发送状态通知，包含压缩锚点数据
      onChunk({
        type: 'status',
        id: this.textBlockId,
        status: 'context-compacted',
        data: {
          trigger: trigger ?? 'auto',
          completedAt: new Date().toISOString(),
          preTokens,
          postTokens,
          durationMs,
        },
      } as unknown as UIMessageChunk);
      return;
    }

    // info steer 边界事件：表示模型在 steer 注入后调整了上下文
    if (msg.subtype === 'steer_boundary') {
      logger.info('[ClaudeCodeStreamAdapter] steer 边界事件', {
        sessionId: this.sid,
      });
      onChunk({
        type: 'status',
        id: this.textBlockId,
        status: 'steer-boundary',
      } as unknown as UIMessageChunk);
      return;
    }

    // info 处理 thinking_tokens 子类型
    // info 将 SDK 的推理 token 估算转换为 thinking 块
    if (msg.subtype === 'thinking_tokens' || msg.thinking_tokens !== undefined) {
      const thinkingTokens = (msg as Record<string, unknown>).thinking_tokens as
        | { budget?: number; used?: number; estimated?: number }
        | undefined;
      if (thinkingTokens) {
        const thinkingChunk = {
          type: 'thinking',
          delta: JSON.stringify(thinkingTokens),
          data: {
            budget: thinkingTokens.budget,
            used: thinkingTokens.used,
            estimated: thinkingTokens.estimated,
          },
        } as unknown as UIMessageChunk;
        onChunk(thinkingChunk);
        logger.info('[ClaudeCodeStreamAdapter] 处理 thinking_tokens 事件', {
          thinkingTokens,
        });
      }
      return;
    }

    // info progress 事件：长时间运行操作的进度更新
    if (msg.subtype === 'progress') {
      const progress = msg.progress as number | undefined;
      const total = msg.total as number | undefined;
      const description = msg.description as string | undefined;
      onChunk({
        type: 'status',
        id: this.textBlockId,
        status: 'progress',
        data: { progress, total, description },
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

  // info 处理 task_event 消息（task_started / task_progress / task_completed）
  private processTaskEventMessage(message: TaskEventMessage, onChunk: ChunkCallback): void {
    const { subtype, taskId, taskName, progress, total, status, result } = message;

    switch (subtype) {
      case 'task_started':
        logger.info('[ClaudeCodeStreamAdapter] 子任务已启动', {
          sessionId: this.sid,
          taskId,
          taskName,
        });
        onChunk({
          type: 'status',
          id: this.textBlockId,
          status: 'task-started',
          data: { taskId, taskName },
        } as unknown as UIMessageChunk);
        break;

      case 'task_progress':
        onChunk({
          type: 'status',
          id: this.textBlockId,
          status: 'task-progress',
          data: { taskId, taskName, progress, total, status },
        } as unknown as UIMessageChunk);
        break;

      case 'task_completed':
        logger.info('[ClaudeCodeStreamAdapter] 子任务已完成', {
          sessionId: this.sid,
          taskId,
          taskName,
          result: result ? result.slice(0, 100) : undefined,
        });
        onChunk({
          type: 'status',
          id: this.textBlockId,
          status: 'task-completed',
          data: { taskId, taskName, result },
        } as unknown as UIMessageChunk);
        break;
    }
  }

  // info 尝试处理未知消息类型
  // info 检查消息是否包含 tool_result 变体、MCP/web_search 工具结果或 task_event
  private tryProcessUnknownMessage(message: SDKMessage, onChunk: ChunkCallback): void {
    const msg = message as unknown as Record<string, unknown>;

    // info 检查是否为 task_event（task_started / task_progress / task_completed）
    if (msg.type === 'task_event') {
      this.processTaskEventMessage(message as unknown as TaskEventMessage, onChunk);
      return;
    }

    // info 检查是否为 tool_result 变体
    if (msg.type === 'tool_result' || (msg.content && Array.isArray(msg.content) && msg.content.some((c: unknown) => (c as Record<string, unknown>)?.type === 'tool_result'))) {
      const content = msg.content as Array<Record<string, unknown>> | undefined;
      const toolResultContent = content?.find((c) => c.type === 'tool_result') as ToolResultContentBlock | undefined;
      if (toolResultContent) {
        const resultText = toolResultContent.content
          .filter((c) => c.type === 'text')
          .map((c) => c.text)
          .join('\n');
        // info 更新工具状态
        const state = this.toolStates.get(toolResultContent.tool_use_id);
        if (state) {
          state.status = toolResultContent.is_error ? 'error' : 'completed';
          state.output = resultText;
          state.endTime = Date.now();
          state.isError = toolResultContent.is_error;
        }
        onChunk({
          type: 'tool-result',
          id: `tool_result_${toolResultContent.tool_use_id}`,
          toolName: 'tool_result',
          result: resultText,
          isError: toolResultContent.is_error,
        } as unknown as UIMessageChunk);
        return;
      }
    }

    // info 检查是否为 MCP 工具结果
    if (msg.type === 'mcp_tool_result') {
      const mcpResult = msg as unknown as McpToolResultContent;
      const resultText = mcpResult.content
        .filter((c) => c.type === 'text')
        .map((c) => c.text)
        .join('\n');
      const fullToolName = `mcp__${mcpResult.server_name}__${mcpResult.tool_name}`;
      // info 更新工具状态（按工具名称查找最近的一个未完成状态）
      const statesByName = this.getToolStatesByName(mcpResult.tool_name);
      const pendingState = statesByName.find((s) => s.status === 'pending' || s.status === 'running');
      if (pendingState) {
        pendingState.status = mcpResult.is_error ? 'error' : 'completed';
        pendingState.output = resultText;
        pendingState.endTime = Date.now();
        pendingState.isError = mcpResult.is_error;
      }
      onChunk({
        type: 'tool-result',
        id: `mcp_result_${mcpResult.tool_name}`,
        toolName: fullToolName,
        result: resultText,
        isError: mcpResult.is_error,
      } as unknown as UIMessageChunk);
      return;
    }

    // info 检查是否为网页搜索工具结果
    if (msg.type === 'web_search_tool_result') {
      const webResult = msg as unknown as WebSearchToolResultContent;
      const resultText = webResult.results
        .map((r) => `[${r.title}](${r.url}): ${r.snippet}`)
        .join('\n');
      onChunk({
        type: 'tool-result',
        id: `web_search_${Date.now()}`,
        toolName: 'web_search',
        result: resultText,
      } as unknown as UIMessageChunk);
      return;
    }

    // info 检查是否为 thinking_tokens 事件
    if (msg.type === 'thinking_tokens') {
      const tokens = msg.tokens as number | undefined;
      onChunk({
        type: 'status',
        status: 'thinking',
        data: { tokens },
      } as unknown as UIMessageChunk);
      return;
    }

    // info 未知消息类型，静默忽略
    logger.debug('[ClaudeCodeStreamAdapter] 忽略未知消息类型', {
      sessionId: this.sid,
      type: msg.type,
    });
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
    // info 清除工具状态
    this.toolStates.clear();
    this.toolStatesByName.clear();
    this.toolStatesByParent.clear();
    this.toolCallIdByIndex.clear();
  }

  // info 添加工具状态并更新多索引 Map
  private addToolState(state: ToolState): void {
    this.toolStates.set(state.toolCallId, state);

    // info 更新按工具名称索引
    let byName = this.toolStatesByName.get(state.toolName);
    if (!byName) {
      byName = new Set();
      this.toolStatesByName.set(state.toolName, byName);
    }
    byName.add(state.toolCallId);

    // info 更新按父工具调用 ID 索引
    if (state.parentToolCallId) {
      let byParent = this.toolStatesByParent.get(state.parentToolCallId);
      if (!byParent) {
        byParent = new Set();
        this.toolStatesByParent.set(state.parentToolCallId, byParent);
      }
      byParent.add(state.toolCallId);
    }
  }

  // info 获取指定工具调用 ID 的状态
  getToolState(toolCallId: string): ToolState | undefined {
    return this.toolStates.get(toolCallId);
  }

  // info 获取指定工具名称的所有状态
  getToolStatesByName(toolName: string): ToolState[] {
    const ids = this.toolStatesByName.get(toolName);
    if (!ids) {
      return [];
    }
    return Array.from(ids)
      .map((id) => this.toolStates.get(id))
      .filter((s): s is ToolState => s !== undefined);
  }

  // info 获取指定父调用的所有子工具状态
  getToolStatesByParent(parentToolCallId: string): ToolState[] {
    const ids = this.toolStatesByParent.get(parentToolCallId);
    if (!ids) {
      return [];
    }
    return Array.from(ids)
      .map((id) => this.toolStates.get(id))
      .filter((s): s is ToolState => s !== undefined);
  }

  // info 获取所有工具状态
  getAllToolStates(): ToolState[] {
    return Array.from(this.toolStates.values());
  }

  // info 清除所有工具状态
  clearToolStates(): void {
    this.toolStates.clear();
    this.toolStatesByName.clear();
    this.toolStatesByParent.clear();
    this.toolCallIdByIndex.clear();
  }

  // info 规范化 MCP 工具名称
  // info 将 mcp__server__tool 格式解析为 { serverName, toolName }
  normalizeMcpToolName(fullToolName: string): { serverName: string; toolName: string } {
    if (fullToolName.startsWith('mcp__')) {
      const parts = fullToolName.split('__');
      if (parts.length >= 3) {
        return {
          serverName: parts[1],
          toolName: parts.slice(2).join('__'),
        };
      }
    }
    return { serverName: '', toolName: fullToolName };
  }

  // info 获取 MCP 工具友好名称
  // info 优先使用 mcpToolMetadata 中注册的友好名称，回退到 normalizeMcpToolName 结果
  getMcpToolFriendlyName(fullToolName: string): string {
    const metadata = this.mcpToolMetadata.get(fullToolName);
    if (metadata) return metadata.name;
    // info 回退到 normalizeMcpToolName
    const { serverName, toolName } = this.normalizeMcpToolName(fullToolName);
    return serverName ? `${serverName}:${toolName}` : toolName;
  }

  // info 更新 chunk 回调（用于驱动复用场景）
  updateChunkCallback(callback: ChunkCallback): void {
    this.chunkCallback = callback;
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