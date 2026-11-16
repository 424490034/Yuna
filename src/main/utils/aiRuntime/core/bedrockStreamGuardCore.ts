/**
 * bedrockStreamGuardCore — Bedrock ConverseStream 断流守卫
 *
 * 口径：
 * - ConverseStream 正常结束以 messageStop 事件为终点；
 * - 流在 messageStop 之前结束（连接中断、网关提前关流）视为可重试的断流失败；
 * - 已产出的增量内容保留，仅不把截断结果终态化为成功。
 */

import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3StreamPart,
} from '@ai-sdk/provider';
import { AiRuntimeError } from './types';

/** 断流失败错误码 */
export const BEDROCK_INCOMPLETE_STREAM_CODE = 'bedrock_incomplete_stream';

/** 断流失败文案（含 stream closed 关键词，沿用传输层可重试分类） */
export const BEDROCK_INCOMPLETE_STREAM_MESSAGE =
  'Bedrock stream closed before a terminal response event (messageStop) was received';

/** 构造可重试的 Bedrock 断流错误 */
export function createBedrockIncompleteStreamError(): AiRuntimeError {
  return new AiRuntimeError(
    BEDROCK_INCOMPLETE_STREAM_CODE,
    BEDROCK_INCOMPLETE_STREAM_MESSAGE,
    undefined,
    true,
  );
}

/** 判定 raw 值是否为 messageStop 事件对象 */
export function isBedrockMessageStopRawValue(rawValue: unknown): boolean {
  return (
    typeof rawValue === 'object' &&
    rawValue !== null &&
    !Array.isArray(rawValue) &&
    'messageStop' in rawValue
  );
}

/** 断流守卫状态 */
interface BedrockStreamGuardState {
  /** 是否已收到 messageStop 终点事件 */
  sawMessageStop: boolean;
  /** 是否已收到显式错误事件（错误由下游按错误路径处理，不再叠加断流判定） */
  sawError: boolean;
  /** 是否已放行 finish 事件 */
  sawFinish: boolean;
}

/**
 * 包装 ConverseStream 流：记录 messageStop，截断流抛出可重试断流错误。
 *
 * 仅消费 raw part 用于判定终点，不向下游透传 raw part；
 * finish 事件在缺少 messageStop 时被扣留，避免截断结果被当成正常结束。
 *
 * @param stream 原始流
 * @returns 守卫后的流
 */
export async function* guardBedrockConverseStream(
  stream: AsyncIterable<LanguageModelV3StreamPart>,
): AsyncGenerator<LanguageModelV3StreamPart> {
  const state: BedrockStreamGuardState = {
    sawMessageStop: false,
    sawError: false,
    sawFinish: false,
  };
  for await (const part of stream) {
    if (part.type === 'raw') {
      if (isBedrockMessageStopRawValue(part.rawValue)) {
        state.sawMessageStop = true;
      }
      continue;
    }
    if (part.type === 'error') {
      state.sawError = true;
      yield part;
      continue;
    }
    if (part.type === 'finish') {
      // info 明确错误终态由错误路径处理；缺少终点且无错误时按断流失败
      const failedTerminal = part.finishReason.unified === 'error';
      if (!state.sawMessageStop && !state.sawError && !failedTerminal) {
        throw createBedrockIncompleteStreamError();
      }
      state.sawFinish = true;
      yield part;
      continue;
    }
    yield part;
  }
  if (!state.sawMessageStop && !state.sawError && !state.sawFinish) {
    throw createBedrockIncompleteStreamError();
  }
}

/** 将 ReadableStream 转为异步迭代器 */
function streamToAsyncIterable(
  stream: ReadableStream<LanguageModelV3StreamPart>,
): AsyncIterable<LanguageModelV3StreamPart> {
  return {
    async *[Symbol.asyncIterator]() {
      const reader = stream.getReader();
      try {
        // info 逐块转发直至底层流结束
        let reading = true;
        while (reading) {
          const { done, value } = await reader.read();
          if (done) {
            reading = false;
            continue;
          }
          yield value;
        }
      } finally {
        reader.releaseLock();
      }
    },
  };
}

/** 将异步迭代器转为 ReadableStream */
function asyncIterableToStream(
  iterable: AsyncIterable<LanguageModelV3StreamPart>,
): ReadableStream<LanguageModelV3StreamPart> {
  const iterator = iterable[Symbol.asyncIterator]();
  return new ReadableStream<LanguageModelV3StreamPart>({
    async pull(controller) {
      try {
        const { done, value } = await iterator.next();
        if (done) {
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel() {
      await iterator.return?.();
    },
  });
}

/**
 * 为 Bedrock 语言模型附加断流守卫：流式调用开启 raw part 采集，
 * 在 messageStop 缺席时以可重试错误结束本轮，保留已产出内容。
 *
 * @param model 原始语言模型
 * @returns 带断流守卫的语言模型
 */
export function withBedrockStreamGuard(model: LanguageModelV3): LanguageModelV3 {
  return {
    specificationVersion: model.specificationVersion,
    provider: model.provider,
    modelId: model.modelId,
    supportedUrls: model.supportedUrls,
    doGenerate: (options: LanguageModelV3CallOptions) => model.doGenerate(options),
    async doStream(options: LanguageModelV3CallOptions) {
      const result = await model.doStream({ ...options, includeRawChunks: true });
      return {
        ...result,
        stream: asyncIterableToStream(
          guardBedrockConverseStream(streamToAsyncIterable(result.stream)),
        ),
      };
    },
  };
}
