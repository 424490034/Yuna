import type { StreamTextResult, ToolSet } from 'ai';
import type { EdgeChatSseEvent } from '../agents/edge/types';
import { aiLogger } from '../../logger';
import type { FinalMessageAccumulator } from './stream/finalMessageAccumulator';
import { AiRuntimeError } from './types';

// info 默认空闲超时 120 秒 — 防止 Provider 连接僵死导致流永远挂起
const DEFAULT_IDLE_TIMEOUT_MS = 120_000;

// info 流式输出处理选项
export interface ChatStreamAdapterOptions {
  // info 中止信号
  signal?: AbortSignal;
  // info 空闲超时（ms），0 表示禁用，默认 120s
  idleTimeoutMs?: number;
}

// info 文本累加器（调用方传入可变引用以追踪完整回复文本）
export interface TextAccumulator {
  text: string;
}

// info 将未知值安全收窄为对象
function toRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  return value as Record<string, unknown>;
}

// info 从流事件中读取文本增量，兼容 text 与 delta 两种字段
function readDeltaText(part: unknown): string {
  const record = toRecord(part);
  if (!record) {
    return '';
  }

  if (typeof record.delta === 'string') {
    return record.delta;
  }

  if (typeof record.text === 'string') {
    return record.text;
  }

  return '';
}

// info 将 tool-call 输入统一解析为对象参数
function readToolArgs(input: unknown): Record<string, unknown> {
  const inputRecord = toRecord(input);
  if (inputRecord) {
    return inputRecord;
  }

  if (typeof input !== 'string' || !input.trim()) {
    return {};
  }

  try {
    return toRecord(JSON.parse(input)) ?? {};
  } catch {
    return {};
  }
}

// info 为异步迭代器添加空闲超时 — 若在 timeoutMs 内无新 chunk 则终止迭代
// info 同时监听 abortSignal，中止时立即退出而非等待超时
// info EdgeChatContextProvider 等非 agent-session 提供方复用，防止 Provider 僵死导致流永久挂起
export async function* withIdleTimeout<T>(
  source: AsyncIterable<T>,
  timeoutMs: number,
  abortSignal?: AbortSignal,
): AsyncIterable<T> {
  const iterator = source[Symbol.asyncIterator]();

  // info 当前轮次 abort 的 reject 函数 — abort 时仅触发当前挂起的一轮
  let currentAbortReject: (() => void) | undefined;

  // info abort 监听器在函数作用域只注册一次，避免每轮循环重复注册造成监听器泄漏
  const onAbort = (): void => {
    currentAbortReject?.();
  };

  if (abortSignal && !abortSignal.aborted) {
    abortSignal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    while (true) {
      if (abortSignal?.aborted) break;

      let timeoutId: ReturnType<typeof setTimeout> | undefined;

      // info 赛车：iterator.next / 空闲超时 / abortSignal 三者竞速
      const racers: [
        Promise<IteratorResult<T>>,
        Promise<never>,
        Promise<never>?,
      ] = [
        iterator.next(),
        new Promise<never>((_, reject) => {
          const timer = setTimeout(() => {
            reject(new Error(`Stream idle timeout after ${timeoutMs}ms`));
          }, timeoutMs);
          // info N10: unref 防止定时器阻止进程退出
          timer.unref?.();
          timeoutId = timer;
        }),
      ];

      if (abortSignal) {
        const abortPromise = new Promise<never>((_, reject) => {
          currentAbortReject = () => reject(new Error('Stream aborted'));
        });
        if (abortSignal.aborted) {
          currentAbortReject?.();
        }
        racers[2] = abortPromise;
      }

      try {
        const result = await Promise.race(
          racers.filter(Boolean) as Promise<IteratorResult<T>>[],
        );
        if (result.done) break;
        yield result.value;
      } catch (err) {
        if (err instanceof Error && err.message === 'Stream aborted') break;
        throw err;
      } finally {
        if (timeoutId !== undefined) clearTimeout(timeoutId);
        // info 本轮结束，解除与当前轮次 reject 的关联，防止下一轮误触发
        currentAbortReject = undefined;
      }
    }
  } finally {
    if (abortSignal) {
      abortSignal.removeEventListener('abort', onAbort);
    }
    if (iterator.return) {
      try {
        // info 不等待 return 完成：源 generator 挂在外部 Promise（LLM 流挂起/queue 等待）时
        // info await 会死锁调用方的 abort 收口路径（paused/error 终态无法广播）；
        // info 中断后源 generator 的清理（collectResult/aborted 回填）在后台自行完成
        void Promise.resolve(iterator.return()).catch(() => {
          /* 忽略清理错误 */
        });
      } catch {
        /* 忽略清理错误 */
      }
    }
  }
}

// info 将 ToolLoopAgent 的 fullStream 转换为 EdgeChatSseEvent 异步迭代器
// info 消除 Edge/Wallpaper/Desktop 三个 Agent 中 ~50 行重复的流处理代码
// info P0-D: 可选 accumulator — 同时维护结构化 finalMessage 快照（text + reasoning + toolCalls + error）
export async function* adaptChatStream(
  streamResult: StreamTextResult<ToolSet, never>,
  options: ChatStreamAdapterOptions,
  textAcc: TextAccumulator,
  accumulator?: FinalMessageAccumulator,
): AsyncIterable<EdgeChatSseEvent> {
  // info 空闲超时保护：防止 Provider 连接僵死导致流永远挂起
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const source =
    idleTimeoutMs > 0
      ? withIdleTimeout(streamResult.fullStream, idleTimeoutMs, options.signal)
      : streamResult.fullStream;

  // info 当前参数流式中的工具名（tool-input-start 登记，tool-call 结束清空；供 delta 事件回填）
  let activeStreamingToolName = '';

  try {
    for await (const part of source) {
      if (options.signal?.aborted) {
        // info abort 时标记 accumulator 错误状态，持久化保留部分输出 + 取消标记
        accumulator?.setError('请求已取消', 'ABORTED');
        yield { type: 'error', message: '请求已取消', code: 'ABORTED' };
        break;
      }

      if (part.type === 'text-delta') {
        const text = readDeltaText(part);
        if (text) {
          textAcc.text += text;
          accumulator?.appendText(text);
          yield { type: 'text-delta', content: text };
        }
        continue;
      }

      if (part.type === 'reasoning-delta') {
        const text = readDeltaText(part);
        if (text) {
          accumulator?.appendReasoning(text);
          yield { type: 'think', content: text };
        }
        continue;
      }

      // info 工具参数流式开始（供调用侧节流判定与进度展示；AI SDK 字段 id 即 toolCallId）
      if (part.type === 'tool-input-start') {
        // info 同步登记活跃工具名（tool-input-delta 事件的 toolName 回填数据源）
        activeStreamingToolName = part.toolName;
        yield {
          type: 'tool-input-start',
          toolName: part.toolName,
          toolCallId: part.id,
        };
        continue;
      }

      // info 工具参数流式增量（截断防护由调用侧字符上限控制）
      if (part.type === 'tool-input-delta') {
        // info delta 字段按 AI SDK 实测读取（text 兜底走既有助手，兼容 provider 差异）
        const delta = readDeltaText(part);
        if (delta) {
          yield {
            type: 'tool-input-delta',
            // info AI SDK 部分事件不携带 toolName：以活跃槽回填（无活跃槽时空串兜底）
            toolName:
              (part as unknown as { toolName?: string }).toolName ??
              activeStreamingToolName,
            toolCallId: part.id,
            delta,
          };
        }
        continue;
      }

      if (part.type === 'tool-call') {
        const args = readToolArgs(part.input);
        // info 参数流结束：清空活跃工具名槽（与调用侧 activeStreamingToolCallId 重置语义一致）
        activeStreamingToolName = '';
        // info P0-D: 累加器记录 tool-call（含 toolCallId 供后续 tool-result 关联）
        const toolCallId = (part as unknown as { toolCallId?: string }).toolCallId;
        accumulator?.addToolCall({
          toolName: part.toolName,
          args,
          toolCallId,
        });
        yield {
          type: 'tool-call',
          toolName: part.toolName,
          args,
          // info M5: 透传 toolCallId，供前端/持久化关联审批与结果
          toolCallId,
        };
        continue;
      }

      if (part.type === 'tool-result') {
        const result =
          part.output ?? (part as unknown as Record<string, unknown>).result;
        const toolCallId = (part as unknown as { toolCallId?: string }).toolCallId;
        // info P0-D: 累加器关联 tool-result（按 toolCallId 或 toolName）
        accumulator?.setToolResult(part.toolName, result, toolCallId);
        yield {
          type: 'tool-result',
          toolName: part.toolName,
          result,
          // info M5: 透传 toolCallId，供前端/持久化关联审批与结果
          toolCallId,
        };
        continue;
      }

      // info 工具执行失败（execute 抛错/超时）— AI SDK v6 生成 tool-error part
      // info 必须显式处理：不消费会破坏工具循环，不转发则前端无法感知失败原因，
      // info 且 collectStreamResult 中该调用无 tool-result → 会被误判为"待审批"
      if (part.type === 'tool-error') {
        const errorPart = part as unknown as {
          toolName?: string;
          toolCallId?: string;
          error?: unknown;
        };
        const errMsg =
          errorPart.error instanceof Error
            ? errorPart.error.message
            : String(errorPart.error ?? '未知错误');
        // info P0-D: 把错误结果 fold 进累加器，避免 tool-call 在 finalMessage 中悬空
        accumulator?.setToolResult(
          errorPart.toolName ?? '',
          { isError: true, message: errMsg },
          errorPart.toolCallId,
        );
        yield {
          type: 'tool-error',
          toolName: errorPart.toolName ?? '',
          toolCallId: errorPart.toolCallId,
          error: errMsg,
        };
        continue;
      }

      // info AI SDK v6: tool-approval-request 事件 — 转发给 streaming 消费者处理审批等待
      if (part.type === 'tool-approval-request') {
        const approvalPart = part as unknown as Record<string, unknown>;
        const toolCall = approvalPart.toolCall as
          Record<string, unknown> | undefined;
        yield {
          type: 'tool-approval-request',
          approvalId: String(approvalPart.approvalId ?? ''),
          toolCallId: String(approvalPart.toolCallId ?? ''),
          // info AI SDK v6: toolName 在 toolCall.toolName，不在顶层
          toolName: String(toolCall?.toolName ?? approvalPart.toolName ?? ''),
          providerMetadata: { args: readToolArgs(toolCall?.input) },
        };
        continue;
      }

      // info provider 流错误（如 HTTP 4xx/5xx）— 必须识别并终止
      // info parseSseStream 在非 2xx 时 yield {type:'error'} 但不抛错；若此处不处理，error part 会被静默忽略，
      // info 导致下游收不到 error 事件、前端 loading 不停且看不到真实报错（ Agent.ts settleWriter 强制终止范式）
      if (part.type === 'error') {
        const err = (part as { error?: unknown }).error;
        const msg = err instanceof Error ? err.message : String(err);
        accumulator?.setError(msg);
        // info 从 AiRuntimeError 提取结构化字段（classifyStreamError 已分类过）
        const errorCode = err instanceof AiRuntimeError ? err.code : 'PROVIDER_ERROR';
        const statusCode = err instanceof AiRuntimeError ? err.statusCode : undefined;
        const retryable = err instanceof AiRuntimeError ? err.retryable : undefined;
        const retryAfterMs = err instanceof AiRuntimeError ? err.retryAfterMs : undefined;
        // info 上游原始错误详情（与日志同源），供事件透传到界面展开
        const detail = err instanceof AiRuntimeError ? err.detail : undefined;
        yield {
          type: 'error',
          message: msg,
          code: errorCode,
          statusCode,
          retryable,
          retryAfterMs,
          detail,
        };
        return;
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('idle timeout')) {
      aiLogger.warn(`[chatStreamAdapter] ${err.message}`);
      const errMsg = `流响应超时（${idleTimeoutMs > 0 ? `${(idleTimeoutMs / 1000).toFixed(0)}s` : '—'}），请重试`;
      // info P0-D: 错误 fold 进 accumulator — 持久化时保留部分输出 + 错误标记
      accumulator?.setError(errMsg, 'STREAM_IDLE_TIMEOUT');
      yield {
        type: 'error',
        message: errMsg,
        code: 'STREAM_IDLE_TIMEOUT',
        retryable: true,
      };
      return;
    }
    // info P0-D: 其他错误也 fold 进 accumulator
    if (err instanceof Error) {
      accumulator?.setError(err.message);
    } else {
      accumulator?.setError(String(err));
    }
    throw err;
  }
}
