// info PersistenceListener - 持久化监听器
// info 将轮次中的消息事件实时持久化到数据库
// info 负责：
// info   - 语义时间追踪（firstTextAt、reasoningStartedAt 等）
// info   - 工具结果消息折叠（ToolResult 收敛）
// info   - MessageStats 统计
// info   - 轮次生命周期的持久化事件绑定

import { aiLogger } from '../../../logger';
import type { AgentSessionMessageEntity } from '../persistence/AgentSessionMessageBackend';
import type { AgentSessionMessageBackend } from '../persistence/AgentSessionMessageBackend';
import type { UIMessageChunk } from 'ai';

const logger = aiLogger;

// info 消息统计
export interface MessageStats {
  textLength: number;
  reasoningLength: number;
  toolCallCount: number;
  toolResultCount: number;
  chunkCount: number;
  errorCount: number;
  streamingDurationMs: number;
}

// info 折叠后的工具结果（避免保存大量冗余数据）
export interface FoldedToolResult {
  toolName: string;
  toolCallId: string;
  input: string;
  isError: boolean;
  outputPreview: string; // 截断后的输出预览（前 500 字符）
}

// info PersistenceListener 选项
export interface PersistenceListenerOptions {
  sessionId: string;
  topicId: string;
  turnId: string;
  backend: AgentSessionMessageBackend;
  role: 'user' | 'assistant' | 'tool';
}

// info PersistenceListener 类
// info 监听轮次中的消息事件，将其持久化到数据库
export class PersistenceListener {
  private readonly options: PersistenceListenerOptions;
  private readonly buffer: UIMessageChunk[] = [];
  private readonly startTime: number;

  // info 语义时间追踪
  private firstTextAt: number | undefined;
  private reasoningStartedAt: number | undefined;
  private reasoningEndedAt: number | undefined;
  private toolCallStartedAt: number | undefined;
  private toolCallEndedAt: number | undefined;
  private streamingStartedAt: number | undefined;

  // info 消息统计
  private stats: MessageStats = {
    textLength: 0,
    reasoningLength: 0,
    toolCallCount: 0,
    toolResultCount: 0,
    chunkCount: 0,
    errorCount: 0,
    streamingDurationMs: 0,
  };

  // info 折叠的工具结果
  private foldedToolResults: FoldedToolResult[] = [];

  constructor(options: PersistenceListenerOptions) {
    this.options = options;
    this.startTime = Date.now();
    this.streamingStartedAt = this.startTime;
  }

  // info 处理流式块
  onChunk(chunk: UIMessageChunk): void {
    this.buffer.push(chunk);
    this.stats.chunkCount++;

    // 更新语义时间
    if (chunk.type === 'text-delta' && !this.firstTextAt) {
      this.firstTextAt = Date.now();
    } else if ((chunk.type === 'reasoning-start' || chunk.type === 'reasoning-delta') && !this.reasoningStartedAt) {
      this.reasoningStartedAt = Date.now();
    }

    // 更新统计
    if (chunk.type === 'text-delta') {
      this.stats.textLength += chunk.delta?.length ?? 0;
    } else if (chunk.type === 'reasoning-delta') {
      this.stats.reasoningLength += chunk.delta?.length ?? 0;
    } else if (chunk.type === 'tool-input-start') {
      this.stats.toolCallCount++;
      if (!this.toolCallStartedAt) {
        this.toolCallStartedAt = Date.now();
      }
    } else if (chunk.type === 'tool-output-available' || chunk.type === 'tool-output-error' || chunk.type === 'tool-output-denied') {
      this.stats.toolResultCount++;
      this.toolCallEndedAt = Date.now();
    } else if (chunk.type === 'error') {
      this.stats.errorCount++;
    }
  }

  // info 处理工具结果（折叠）
  onToolResult(toolName: string, toolCallId: string, input: string, output: string, isError: boolean): void {
    this.foldedToolResults.push({
      toolName,
      toolCallId,
      input: input.length > 500 ? input.slice(0, 500) + '...' : input,
      isError,
      outputPreview: output.length > 500 ? output.slice(0, 500) + '...' : output,
    });
  }

  // info 标记推理结束
  onReasoningEnd(): void {
    this.reasoningEndedAt = Date.now();
  }

  // info 获取收集到的块
  getCollectedChunks(): UIMessageChunk[] {
    return this.buffer;
  }

  // info 获取语义时间追踪数据
  getSemanticTimings(): AgentSessionMessageEntity['semanticTimings'] {
    return {
      firstTextAt: this.firstTextAt,
      reasoningStartedAt: this.reasoningStartedAt,
      reasoningEndedAt: this.reasoningEndedAt,
      toolCallStartedAt: this.toolCallStartedAt,
      toolCallEndedAt: this.toolCallEndedAt,
      streamingStartedAt: this.streamingStartedAt,
      streamingEndedAt: Date.now(),
    };
  }

  // info 获取消息统计
  getMessageStats(): MessageStats {
    this.stats.streamingDurationMs = Date.now() - this.startTime;
    return { ...this.stats };
  }

  // info 获取折叠的工具结果
  getFoldedToolResults(): FoldedToolResult[] {
    return [...this.foldedToolResults];
  }

  // info 构建消息内容
  // info 从缓冲的块中提取完整文本内容
  buildContent(): string {
    const textParts: string[] = [];
    for (const chunk of this.buffer) {
      if (chunk.type === 'text-delta') {
        textParts.push(chunk.delta ?? '');
      }
    }
    return textParts.join('');
  }

  // info 持久化消息
  // info 将当前监听器的消息持久化到后端
  async flush(): Promise<void> {
    const { backend, sessionId, topicId, turnId, role } = this.options;
    const content = this.buildContent();

    const message: AgentSessionMessageEntity = {
      sessionId,
      topicId,
      turnId,
      role,
      content,
      createdAt: Date.now(),
    };

    // 如果有关联的工具结果，附加到消息
    if (this.foldedToolResults.length > 0) {
      message.toolCalls = this.foldedToolResults.map((r) => ({
        name: r.toolName,
        input: r.input,
        result: r.outputPreview,
      }));
    }

    // 获取语义时间
    const timings = this.getSemanticTimings();

    await backend.saveMessageWithTimings(message, timings);

    logger.info('[PersistenceListener] 消息已持久化', {
      sessionId,
      turnId,
      role,
      contentLength: content.length,
      toolCallCount: this.stats.toolCallCount,
      toolResultCount: this.stats.toolResultCount,
      streamingDurationMs: this.stats.streamingDurationMs,
    });
  }

  // info 重置状态
  reset(): void {
    this.buffer.length = 0;
    this.firstTextAt = undefined;
    this.reasoningStartedAt = undefined;
    this.reasoningEndedAt = undefined;
    this.toolCallStartedAt = undefined;
    this.toolCallEndedAt = undefined;
    this.stats = {
      textLength: 0,
      reasoningLength: 0,
      toolCallCount: 0,
      toolResultCount: 0,
      chunkCount: 0,
      errorCount: 0,
      streamingDurationMs: 0,
    };
    this.foldedToolResults = [];
  }
}