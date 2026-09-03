// info IpcWebContentsListener — 将 StreamManager 的 chunk/done/error 事件通过 IPC 推送到渲染进程
// info  的 WebContentsListener 模式，适配 nodeServer 架构
// info F72: 内置 ChatChunk → AI SDK UIMessageChunk 格式转换
// info 确保发送到渲染进程的 chunk 符合 AI SDK useChat 期望的 text-start→text-delta→text-end 协议

import type { WebContents } from 'electron';
import type {
  StreamListener,
  ListenerKind,
  StreamChunkPayload,
  StreamDonePayload,
  StreamErrorPayload,
} from '../types';
import type { ChatChunk } from '../types';
import { aiLogger } from '../../../../logger';

// info IPC 通道名（使用 IpcMainKey 枚举值）
const STREAM_CHUNK_CHANNEL = 'edge-ai-stream:chunk';
const STREAM_DONE_CHANNEL = 'edge-ai-stream:done';
const STREAM_ERROR_CHANNEL = 'edge-ai-stream:error';

// info P0-B: chunk coalescing 参数 — 减少 IPC 消息量
// info 16ms ≈ 60fps，避免感知延迟；2048 字符触发提前 flush 防大块延迟
const COALESCE_INTERVAL_MS = 16;
const COALESCE_MAX_BUFFER_CHARS = 2048;

// info AI SDK UIMessageChunk 兼容的 text 相关类型
interface AiSdkTextStart {
  type: 'text-start';
  id: string;
}

interface AiSdkTextDelta {
  type: 'text-delta';
  id: string;
  delta: string;
}

interface AiSdkTextEnd {
  type: 'text-end';
  id: string;
}

// info AI SDK 兼容的 thinking/reasoning 类型
interface AiSdkReasoningStart {
  type: 'reasoning-start';
  id: string;
}

interface AiSdkReasoningDelta {
  type: 'reasoning-delta';
  id: string;
  delta: string;
}

interface AiSdkReasoningEnd {
  type: 'reasoning-end';
  id: string;
}

// info AI SDK 兼容的 tool 相关类型
interface AiSdkToolInputStart {
  type: 'tool-input-start';
  toolCallId: string;
  toolName: string;
}

interface AiSdkToolInputAvailable {
  type: 'tool-input-available';
  toolCallId: string;
  toolName: string;
  input: unknown;
}

interface AiSdkToolOutputAvailable {
  type: 'tool-output-available';
  toolCallId: string;
  output: unknown;
}

// info P1-A: 工具输出错误 chunk — 中止/错误时为未完成的 tool-call 补发终止信号
interface AiSdkToolOutputError {
  type: 'tool-output-error';
  toolCallId: string;
  errorText: string;
}

// info AI SDK 兼容 chunk 联合类型
type AiSdkChunk =
  | AiSdkTextStart
  | AiSdkTextDelta
  | AiSdkTextEnd
  | AiSdkReasoningStart
  | AiSdkReasoningDelta
  | AiSdkReasoningEnd
  | AiSdkToolInputStart
  | AiSdkToolInputAvailable
  | AiSdkToolOutputAvailable
  | AiSdkToolOutputError
  | ChatChunk; // info done / error / token-usage / tool-approval-request 等其他类型透传

// info P1-A: 在途工具调用追踪条目（用于 onPaused/onError 时补发 tool-output-error）
interface PendingToolEntry {
  // info 生成的稳定 toolCallId
  toolCallId: string;
  // info 工具名称（用于按名匹配 tool-result）
  toolName: string;
}

// info 每个流的文本状态追踪
interface TextStreamState {
  // info 文本是否已开始（是否已发送 text-start）
  textStarted: boolean;
  // info 文本 ID（用于关联 text-start / text-delta / text-end）
  textId: string;
  // info 推理文本是否已开始
  reasoningStarted: boolean;
  // info 推理文本 ID
  reasoningId: string;
  // info 工具调用计数器（用于生成唯一 toolCallId）
  toolCounter: number;
  // info 最近一次 tool-call 对应的生成 toolCallId（用于 tool-approval-request 对齐）
  lastToolCallId: string;
  // info P1-A: 已发送 tool-input-available 但未匹配 tool-output-available 的工具调用
  // info key = toolCallId；onPaused/onError 时遍历补发 tool-output-error
  pendingTools: Map<string, PendingToolEntry>;
}

// info IpcWebContentsListener — 将流事件转发到渲染进程
export class IpcWebContentsListener implements StreamListener {
  readonly id: string;

  // info TD2: Listener 类型 — 显式契约，替代 ID 前缀匹配
  readonly kind: ListenerKind = 'ipc';

  // info 目标 WebContents（渲染进程窗口）
  private sender: WebContents;
  // info 是否存活
  private alive = true;
  // info 文本流状态追踪（用于 ChatChunk → AI SDK 格式转换）
  private textState: TextStreamState;

  // info P0-B: text-delta coalescing 缓冲 — 累积连续 delta 字符，按时间/大小窗口批量发送
  // info textBuffer 在 textStarted=true 期间累积，达到阈值或定时器触发时作为单个 text-delta 发送
  private textBuffer = '';
  private textBufferTimer: ReturnType<typeof setTimeout> | null = null;

  // info P0-B: reasoning-delta coalescing 缓冲（独立于 text）
  private reasoningBuffer = '';
  private reasoningBufferTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(sender: WebContents, id: string) {
    this.sender = sender;
    this.id = `ipc-${id}`;
    this.textState = {
      textStarted: false,
      textId: `text-${id}`,
      reasoningStarted: false,
      reasoningId: `reasoning-${id}`,
      toolCounter: 0,
      lastToolCallId: '',
      pendingTools: new Map(),
    };
  }

  // info 转发 chunk 到渲染进程（含格式转换 + P0-B coalescing）
  onChunk(payload: StreamChunkPayload): void {
    if (!this.alive || this.sender.isDestroyed()) return;

    const topicId = this.id.replace('ipc-', '');

    // info P0-B: 对 text-delta 走 coalescing 路径，其他类型先 flush 再透传
    const chunk = payload.chunk;
    if (chunk.type === 'text-delta') {
      this.bufferTextDelta(chunk.content, topicId);
      return;
    }
    if (chunk.type === 'think') {
      this.bufferReasoningDelta(chunk.content, topicId);
      return;
    }

    // info 非 text-delta：先 flush 累积缓冲，保证 chunk 顺序
    this.flushAll(topicId);

    // info 将内部 ChatChunk 转换为 AI SDK 兼容格式后发送
    const aiChunks = this.convertToAiSdkChunks(chunk);
    for (const c of aiChunks) {
      this.sender.send(STREAM_CHUNK_CHANNEL, {
        topicId,
        chunk: c,
      });
    }
  }

  // info P0-B: 缓冲 text-delta — 累积到阈值或定时器触发时批量发送
  private bufferTextDelta(delta: string, topicId: string): void {
    // info 首次 text-delta 前发送 text-start
    if (!this.textState.textStarted) {
      this.sender.send(STREAM_CHUNK_CHANNEL, {
        topicId,
        chunk: {
          type: 'text-start',
          id: this.textState.textId,
        },
      });
      this.textState.textStarted = true;
    }

    this.textBuffer += delta;

    // info 达到字符上限立即 flush（避免大块延迟）
    if (this.textBuffer.length >= COALESCE_MAX_BUFFER_CHARS) {
      this.flushText(topicId);
      return;
    }

    // info 启动定时器（首次缓冲时），16ms 后 flush
    if (this.textBufferTimer === null) {
      this.textBufferTimer = setTimeout(() => {
        this.textBufferTimer = null;
        this.flushText(topicId);
      }, COALESCE_INTERVAL_MS);
      // info N10: unref 防止定时器阻止进程退出
      this.textBufferTimer.unref?.();
    }
  }

  // info P0-B: flush text-delta 缓冲
  private flushText(topicId: string): void {
    if (this.textBufferTimer !== null) {
      clearTimeout(this.textBufferTimer);
      this.textBufferTimer = null;
    }
    if (this.textBuffer.length === 0) return;
    // info 定时器回调路径需检查 sender 是否已销毁
    if (this.sender.isDestroyed()) {
      this.textBuffer = '';
      return;
    }

    this.sender.send(STREAM_CHUNK_CHANNEL, {
      topicId,
      chunk: {
        type: 'text-delta',
        id: this.textState.textId,
        delta: this.textBuffer,
      },
    });
    this.textBuffer = '';
  }

  // info P0-B: 缓冲 reasoning-delta（与 text 独立窗口）
  private bufferReasoningDelta(delta: string, topicId: string): void {
    if (!this.textState.reasoningStarted) {
      this.sender.send(STREAM_CHUNK_CHANNEL, {
        topicId,
        chunk: {
          type: 'reasoning-start',
          id: this.textState.reasoningId,
        },
      });
      this.textState.reasoningStarted = true;
    }

    this.reasoningBuffer += delta;

    if (this.reasoningBuffer.length >= COALESCE_MAX_BUFFER_CHARS) {
      this.flushReasoning(topicId);
      return;
    }

    if (this.reasoningBufferTimer === null) {
      this.reasoningBufferTimer = setTimeout(() => {
        this.reasoningBufferTimer = null;
        this.flushReasoning(topicId);
      }, COALESCE_INTERVAL_MS);
      this.reasoningBufferTimer.unref?.();
    }
  }

  // info P0-B: flush reasoning-delta 缓冲
  private flushReasoning(topicId: string): void {
    if (this.reasoningBufferTimer !== null) {
      clearTimeout(this.reasoningBufferTimer);
      this.reasoningBufferTimer = null;
    }
    if (this.reasoningBuffer.length === 0) return;
    // info 定时器回调路径需检查 sender 是否已销毁
    if (this.sender.isDestroyed()) {
      this.reasoningBuffer = '';
      return;
    }

    this.sender.send(STREAM_CHUNK_CHANNEL, {
      topicId,
      chunk: {
        type: 'reasoning-delta',
        id: this.textState.reasoningId,
        delta: this.reasoningBuffer,
      },
    });
    this.reasoningBuffer = '';
  }

  // info P0-B: flush 所有缓冲（text + reasoning）
  private flushAll(topicId: string): void {
    this.flushText(topicId);
    this.flushReasoning(topicId);
  }

  // info P1-A: 终止时为所有未完成的工具调用补发 tool-output-error
  // info  finalizeInterruptedParts — 防止 UI 永远显示 "loading"
  // info 在 onPaused / onError 之前调用，确保渲染端 tool UI 进入终止状态
  private finalizeInterruptedTools(topicId: string, reason: string): void {
    if (this.textState.pendingTools.size === 0) return;

    for (const [toolCallId] of this.textState.pendingTools) {
      this.sender.send(STREAM_CHUNK_CHANNEL, {
        topicId,
        chunk: {
          type: 'tool-output-error',
          toolCallId,
          errorText: reason,
        },
      });
    }
    aiLogger.info(
      `[IpcWebContentsListener] finalizeInterruptedTools: 补发 ${this.textState.pendingTools.size} 个 tool-output-error, reason=${reason}`,
    );
    this.textState.pendingTools.clear();
  }

  // info 流完成 — 通知渲染进程（含 text-end）
  onDone(payload: StreamDonePayload): void {
    if (!this.alive || this.sender.isDestroyed()) return;
    const topicId = this.id.replace('ipc-', '');
    // info P0-B: 关闭前 flush 残留缓冲
    this.flushAll(topicId);
    // info 发送 text-end 关闭文本流（如果尚未关闭）
    if (this.textState.textStarted) {
      this.sender.send(STREAM_CHUNK_CHANNEL, {
        topicId,
        chunk: {
          type: 'text-end',
          id: this.textState.textId,
        },
      });
      this.textState.textStarted = false;
    }
    // info 发送 reasoning-end（如果尚未关闭）
    if (this.textState.reasoningStarted) {
      this.sender.send(STREAM_CHUNK_CHANNEL, {
        topicId,
        chunk: {
          type: 'reasoning-end',
          id: this.textState.reasoningId,
        },
      });
      this.textState.reasoningStarted = false;
    }
    this.sender.send(STREAM_DONE_CHANNEL, payload);
    // info done 后 listener 保持存活 — steer/agent-session 链式续跑（D10 carried listeners）
    // info 需在 done 后重新挂载并继续接收事件；listener 生命周期与流绑定（宽限期随流释放，
    // info 窗口销毁由 isDestroyed 兜底），error/paused 终态自杀语义不变
  }

  // info 流暂停
  onPaused(payload: StreamDonePayload): void {
    if (!this.alive || this.sender.isDestroyed()) return;
    const topicId = this.id.replace('ipc-', '');
    // info P0-B: 暂停前 flush 残留缓冲
    this.flushAll(topicId);
    // info P1-A: 为未完成的工具调用补发 tool-output-error（避免 UI 永远 loading）
    this.finalizeInterruptedTools(topicId, 'Interrupted by user');
    // info 暂停前关闭文本流
    if (this.textState.textStarted) {
      this.sender.send(STREAM_CHUNK_CHANNEL, {
        topicId,
        chunk: {
          type: 'text-end',
          id: this.textState.textId,
        },
      });
      this.textState.textStarted = false;
    }
    if (this.textState.reasoningStarted) {
      this.sender.send(STREAM_CHUNK_CHANNEL, {
        topicId,
        chunk: {
          type: 'reasoning-end',
          id: this.textState.reasoningId,
        },
      });
      this.textState.reasoningStarted = false;
    }
    this.sender.send(STREAM_DONE_CHANNEL, { ...payload, paused: true });
    this.alive = false;
  }

  // info 流错误 — 通知渲染进程，携带结构化错误信息
  onError(payload: StreamErrorPayload): void {
    if (!this.alive || this.sender.isDestroyed()) return;
    const topicId = this.id.replace('ipc-', '');
    // info P0-B: 出错前 flush 残留缓冲（保留已生成的部分文本）
    this.flushAll(topicId);
    // info P1-A: 为未完成的工具调用补发 tool-output-error
    const errorReason = payload.error?.message
      ? `Stream errored: ${payload.error.message}`
      : 'Stream errored before tool completed';
    this.finalizeInterruptedTools(topicId, errorReason);
    // info 出错前关闭文本流
    if (this.textState.textStarted) {
      this.sender.send(STREAM_CHUNK_CHANNEL, {
        topicId,
        chunk: {
          type: 'text-end',
          id: this.textState.textId,
        },
      });
      this.textState.textStarted = false;
    }
    // info 发送结构化错误信息（含 errorCode/statusCode/retryable），渲染进程可用于分类展示和重试决策
    this.sender.send(STREAM_ERROR_CHANNEL, {
      topicId: payload.topicId,
      executionId: payload.executionId,
      error: {
        name: payload.error.name,
        message: payload.error.message,
        stack: payload.error.stack,
      },
      errorCode: payload.errorCode,
      statusCode: payload.statusCode,
      retryable: payload.retryable,
      retryAfterMs: payload.retryAfterMs,
    });
    this.alive = false;
  }

  // info 是否存活
  isAlive(): boolean {
    return this.alive && !this.sender.isDestroyed();
  }

  // ──────────────── private ────────────────

  // info 将内部 ChatChunk 转换为 AI SDK 兼容的 UIMessageChunk 数组
  // info P0-B: text-delta / think 走独立 coalescing 路径，不再进入此处
  // info 此函数仅处理：tool-call / tool-result / tool-approval-request / done / error / token-usage
  private convertToAiSdkChunks(chunk: ChatChunk): AiSdkChunk[] {
    const result: AiSdkChunk[] = [];

    switch (chunk.type) {
      // info P0-B: text-delta / think 已由 bufferTextDelta / bufferReasoningDelta 处理
      // info 此处仅保留 default 兜底以防类型遗漏
      case 'text-delta':
      case 'think':
        break;

      case 'tool-call': {
        // info 将 { type: 'tool-call', toolName, args } → { type: 'tool-input-start' + 'tool-input-available' }
        // info P1-A: 稳定 toolCallId，记入 pendingTools 供后续 tool-result 匹配 / 中止时补错
        const toolId = `tool-${++this.textState.toolCounter}-${chunk.toolName}`;
        // info 保存最近 toolCallId，用于 tool-approval-request 对齐
        this.textState.lastToolCallId = toolId;
        // info P1-A: 记入 pending 等待 tool-result 配对
        this.textState.pendingTools.set(toolId, {
          toolCallId: toolId,
          toolName: chunk.toolName,
        });
        result.push({
          type: 'tool-input-start',
          toolCallId: toolId,
          toolName: chunk.toolName,
        });
        result.push({
          type: 'tool-input-available',
          toolCallId: toolId,
          toolName: chunk.toolName,
          input: chunk.args,
        });
        break;
      }

      case 'tool-result': {
        // info P1-A: 按 toolName 匹配最早一个 pending 工具调用，复用其 toolCallId
        // info 修复原 bug：tool-result 不再自增计数器生成新 ID，与 tool-call 配对
        let matchedId: string | undefined;
        for (const [id, entry] of this.textState.pendingTools) {
          if (entry.toolName === chunk.toolName) {
            matchedId = id;
            break;
          }
        }
        // info 若无匹配（孤儿 tool-result），退回旧逻辑生成新 ID（兼容性兜底）
        const toolId =
          matchedId ?? `tool-${++this.textState.toolCounter}-${chunk.toolName}`;
        if (matchedId) {
          this.textState.pendingTools.delete(matchedId);
        }
        this.textState.lastToolCallId = toolId;
        result.push({
          type: 'tool-output-available',
          toolCallId: toolId,
          output: chunk.result,
        });
        break;
      }

      case 'tool-approval-request': {
        // info 使用与 tool-call 相同的 toolCallId，保证渲染端能匹配到正确 ToolUIPart
        // info needsApproval 工具无前置 tool-call（SDK 不执行），lastToolCallId 为空，
        // info 此时按 toolName 生成稳定 ID 兜底，避免审批卡片 toolCallId 为空字符串
        const toolId =
          this.textState.lastToolCallId ||
          `tool-${++this.textState.toolCounter}-${chunk.toolName}`;
        result.push({
          ...chunk,
          toolCallId: toolId,
        });
        break;
      }

      // info done / error / token-usage 等直接透传
      default:
        result.push(chunk);
        break;
    }

    return result;
  }
}
