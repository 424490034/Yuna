// info 空完成重试模型包装 — 把可回放安全的空完成重试接到真实模型流式调用路径
// info 仅在「尚未产出可见内容」前允许丢弃本次尝试并重发；预输出事件先缓冲，
// info 首个文本/推理/图片/工具调用事件提交本次尝试并恢复实时流。
import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3StreamPart,
  LanguageModelV3StreamResult,
} from '@ai-sdk/provider';
import { aiLogger } from '../../logger';
import {
  MAX_EMPTY_COMPLETION_RETRIES,
  emptyCompletionBackoffMs,
  isMeaningfulCompletionEvent,
  shouldRetryEmptyCompletion,
  type AssistantContentBlockLike,
  type AssistantMessageLike,
  type CompletionEventLike,
} from './emptyCompletionRetryCore';

// info 包装选项
export interface EmptyCompletionRetryModelOptions {
  // info 请求中止信号（已中止时不重试）
  signal?: AbortSignal;
  // info 显式接受空响应（true 时不重试）
  acceptEmptyResponse?: boolean;
  // info 重试上限（缺省沿用核心常量）
  maxRetries?: number;
  // info 退避时延注入（测试用，缺省按尝试次数指数退避）
  retryDelayMs?: (attempt: number) => number;
  // info 重试可观测回调
  onRetry?: (info: { attempt: number; delayMs: number }) => void;
}

// info 单次尝试的事件分类
type AttemptOutcome = { kind: 'retry' } | { kind: 'deliver' };

// info 判断流事件是否提交本次尝试（映射 AI SDK part 到核心判据事件）
function toCompletionEvent(part: LanguageModelV3StreamPart): CompletionEventLike {
  switch (part.type) {
    case 'text-delta':
      return { type: 'text_delta', delta: part.delta };
    case 'reasoning-delta':
      return { type: 'thinking_delta', delta: part.delta };
    case 'tool-input-delta':
      return { type: 'toolcall_delta', delta: part.delta };
    case 'text-end':
    case 'reasoning-end':
    case 'tool-input-end':
    case 'tool-input-start':
      return { type: part.type };
    case 'file':
      return { type: 'image_end' };
    case 'tool-call':
      return { type: 'toolcall_delta', delta: 'final' };
    default:
      return { type: part.type };
  }
}

// info 把终止 part 转为核心判据所需的消息形状
function toCompletedMessage(
  finish: Extract<LanguageModelV3StreamPart, { type: 'finish' }>,
  content: AssistantContentBlockLike[],
): AssistantMessageLike {
  return {
    content,
    stopReason: finish.finishReason.unified,
    usage: { output: finish.usage.outputTokens.total ?? 0 },
  };
}

// info 等待退避时延（中止信号优先中断）
function waitDelay(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (delayMs <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new Error('aborted'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

// info 消费一次尝试：缓冲预输出事件，返回重试或交付结论
async function runAttempt(
  stream: ReadableStream<LanguageModelV3StreamPart>,
  options: EmptyCompletionRetryModelOptions,
  attempts: number,
  canRetry: boolean,
  emit: (part: LanguageModelV3StreamPart) => void,
): Promise<AttemptOutcome> {
  const reader = stream.getReader();
  const buffered: LanguageModelV3StreamPart[] = [];
  const content: AssistantContentBlockLike[] = [];
  let committed = options.acceptEmptyResponse === true;

  // info 交付缓冲 + 终止事件
  const deliver = (terminal?: LanguageModelV3StreamPart): AttemptOutcome => {
    for (const part of buffered) emit(part);
    buffered.length = 0;
    if (terminal) emit(terminal);
    return { kind: 'deliver' };
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;

      if (value.type === 'finish' || value.type === 'error') {
        const completedMessage = value.type === 'finish' ? toCompletedMessage(value, content) : undefined;
        const retry =
          canRetry &&
          shouldRetryEmptyCompletion({
            committed,
            completedMessage,
            attempts,
            acceptEmptyResponse: options.acceptEmptyResponse,
          });
        if (retry) {
          // info 丢弃本次尝试：取消底层 reader 释放连接
          void reader.cancel().catch(() => {});
          return { kind: 'retry' };
        }
        return deliver(value);
      }

      // info 累积可见内容（终止判据用）
      if (value.type === 'text-delta' && value.delta.length > 0) {
        content.push({ type: 'text', text: value.delta });
      } else if (value.type === 'file' || value.type === 'tool-call') {
        content.push(value.type === 'file' ? { type: 'image' } : { type: 'toolCall' });
      }

      const meaningful = isMeaningfulCompletionEvent(toCompletionEvent(value));
      if (!committed && !meaningful) {
        buffered.push(value);
        continue;
      }
      committed = true;
      for (const part of buffered) emit(part);
      buffered.length = 0;
      emit(value);
    }

    // info 流无终止事件：空完成仍按核心判据决定是否重发
    const retry =
      canRetry &&
      shouldRetryEmptyCompletion({
        committed,
        completedMessage: { content },
        attempts,
        acceptEmptyResponse: options.acceptEmptyResponse,
      });
    return retry ? { kind: 'retry' } : deliver();
  } finally {
    reader.releaseLock();
  }
}

// info 构造重放安全流（按尝试串行：空完成丢弃并重发，提交后保持实时）
function createReplaySafeStream(
  attempt: () => PromiseLike<LanguageModelV3StreamResult>,
  options: EmptyCompletionRetryModelOptions,
  firstResult: LanguageModelV3StreamResult,
): ReadableStream<LanguageModelV3StreamPart> {
  const maxRetries = options.maxRetries ?? MAX_EMPTY_COMPLETION_RETRIES;
  return new ReadableStream<LanguageModelV3StreamPart>({
    async start(controller) {
      let attempts = 0;
      let pending: LanguageModelV3StreamResult | undefined = firstResult;
      for (;;) {
        if (options.signal?.aborted) {
          controller.error(
            options.signal.reason instanceof Error ? options.signal.reason : new Error('aborted'),
          );
          return;
        }
        try {
          const result = pending ?? (await attempt());
          pending = undefined;
          const outcome = await runAttempt(result.stream, options, attempts, attempts < maxRetries, (part) => {
            controller.enqueue(part);
          });
          if (outcome.kind === 'deliver') {
            controller.close();
            return;
          }
          const delayMs = options.retryDelayMs
            ? options.retryDelayMs(attempts)
            : emptyCompletionBackoffMs(attempts);
          attempts += 1;
          options.onRetry?.({ attempt: attempts, delayMs });
          aiLogger.warn(
            `[emptyCompletionRetry] 第 ${attempts} 次空完成，${delayMs}ms 后重发请求`,
          );
          await waitDelay(delayMs, options.signal);
        } catch (error) {
          controller.error(error);
          return;
        }
      }
    },
  });
}

// info 包装模型：仅拦截 doStream，其余能力原样委托
export function withEmptyCompletionRetryModel(
  model: LanguageModelV3,
  options: EmptyCompletionRetryModelOptions = {},
): LanguageModelV3 {
  // info 显式委托字段并绑定 this，避免类实例私有字段在包装对象上失效
  type SupportedUrls = LanguageModelV3['supportedUrls'];
  const supportedUrls: SupportedUrls =
    typeof model.supportedUrls === 'function'
      ? (((model.supportedUrls as unknown as () => SupportedUrls).bind(model)) as unknown as SupportedUrls)
      : model.supportedUrls;
  return {
    specificationVersion: model.specificationVersion,
    provider: model.provider,
    modelId: model.modelId,
    supportedUrls,
    doGenerate: model.doGenerate.bind(model),
    doStream: async (callOptions: LanguageModelV3CallOptions) => {
      // info 已中止：不包装重试，保持既有中止语义
      if (options.signal?.aborted) {
        return model.doStream(callOptions);
      }
      // info 首次尝试同步建流，确保建连错误仍抛给既有重试层
      const firstResult = await model.doStream(callOptions);
      const stream = createReplaySafeStream(
        () => model.doStream(callOptions),
        options,
        firstResult,
      );
      return { ...firstResult, stream };
    },
  };
}
