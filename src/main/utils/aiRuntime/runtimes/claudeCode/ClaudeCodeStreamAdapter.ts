// info Claude Agent SDK 流式适配器
// info 将 SDK 流消息（SDKMessage）转换为 UIMessageChunk 格式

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

// info 流式适配器选项
export interface StreamAdapterOptions {
  // info 会话 ID，用于日志追踪
  sessionId?: string;
}

// info 块回调
export type ChunkCallback = (chunk: UIMessageChunk) => void;

// info 流式适配器类
// info 将 SDK 的 SDKMessage 流转换为 UIMessageChunk 流
export class ClaudeCodeStreamAdapter {
  private readonly options: StreamAdapterOptions;
  private textBlockId = 'claude_text';
  private reasoningBlockId = 'claude_reasoning';
  private isInReasoning = false;
  private isInText = false;
  private sid: string;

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
        onChunk({
          type: 'tool-call-begin',
          id: block.id ?? `tool_${Date.now()}`,
          toolName: block.name,
          args: JSON.stringify(block.input),
        } as unknown as UIMessageChunk);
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
  private processResultMessage(message: SDKResultMessage, onChunk: ChunkCallback): void {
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

    if (message.subtype === 'success') {
      onChunk({
        type: 'finish',
        id: this.textBlockId,
        finishReason: 'stop',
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

  // info 处理 system 消息
  private processSystemMessage(message: SDKStatusMessage | SDKMessage, onChunk: ChunkCallback): void {
    const msg = message as Record<string, unknown>;
    if (msg.subtype === 'status') {
      const statusMsg = message as SDKStatusMessage;
      onChunk({
        type: 'status',
        id: this.textBlockId,
        status: statusMsg.status,
      } as unknown as UIMessageChunk);
    }
    // info 其他 system 子类型（init、compact_boundary 等）忽略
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

  // info 重置内部状态
  reset(): void {
    this.isInReasoning = false;
    this.isInText = false;
    this.textBlockId = 'claude_text';
    this.reasoningBlockId = 'claude_reasoning';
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