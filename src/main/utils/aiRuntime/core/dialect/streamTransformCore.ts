/**
 * 内联工具流转换：把 provider 文本流中的协议块还原为原生工具调用。
 *
 * 口径：
 * - 在模型中间件层（wrapStream）转换，位于 SDK 步进循环之前，
 *   因此转换出的 tool-call 会被原生执行并继续下一步；
 * - 文本段按需开合，工具调用前后的正文顺序保持不变；
 * - 未知工具与非法参数按泄漏丢弃并观测，不阻断流。
 */

import { wrapLanguageModel, type LanguageModel } from 'ai';
import type {
  LanguageModelV3FinishReason,
  LanguageModelV3StreamPart,
} from '@ai-sdk/provider';
import { createIncrementalToolCallDecoder } from './decoder';
import { repairLeaks } from './leakGuard';
import { stripNativeToolsFromCallOptions } from '../toolCapabilityStrip';
import type { DialectId, DialectToolCall } from './types';

/** 解码后的流片段 */
export type InlineStreamPart =
  | { type: 'text'; text: string }
  | { type: 'tool-call'; toolCallId: string; toolName: string; input: unknown };

/** 解码器参数 */
export interface InlineStreamDecoderOptions {
  /** 方言标识 */
  dialectId: DialectId;
  /** 可执行工具名集合（未知工具按泄漏丢弃） */
  toolNames: ReadonlySet<string>;
  /** 泄漏/非法调用观测 */
  onDrop?: (info: { kind: 'unknown-tool' | 'invalid-args' | 'leak'; detail: string }) => void;
}

/** 解码器形状 */
export interface InlineStreamDecoder {
  /** 追加文本块 */
  feed(chunk: string): InlineStreamPart[];
  /** 冲刷剩余缓冲 */
  flush(): InlineStreamPart[];
}

/**
 * 创建内联调用解码器
 *
 * @param options 方言与工具名集合
 * @returns 解码器
 */
export function createInlineStreamDecoder(options: InlineStreamDecoderOptions): InlineStreamDecoder {
  const decoder = createIncrementalToolCallDecoder(options.dialectId);
  let callSeq = 0;

  /** 单次调用 → 流片段 */
  const toToolPart = (call: DialectToolCall): InlineStreamPart | null => {
    if (!options.toolNames.has(call.name)) {
      options.onDrop?.({ kind: 'unknown-tool', detail: call.name });
      return null;
    }
    if (!call.valid || typeof call.args !== 'object' || call.args === null) {
      // info 参数解析失败不静默丢弃：仍产出工具调用，交由 SDK 入参校验回灌错误结果，
      // info 让模型收到可纠正的反馈，而不是调用蒸发后凭空重规划/停滞
      options.onDrop?.({ kind: 'invalid-args', detail: call.name });
      callSeq += 1;
      return {
        type: 'tool-call',
        toolCallId: `inline-tc-${callSeq}`,
        toolName: call.name,
        input: call.args,
      };
    }
    callSeq += 1;
    return {
      type: 'tool-call',
      toolCallId: `inline-tc-${callSeq}`,
      toolName: call.name,
      input: call.args,
    };
  };

  /** 把解析结论转换为流片段（保持文本/调用顺序） */
  const toParts = (result: ReturnType<typeof decoder.push>): InlineStreamPart[] => {
    const parts: InlineStreamPart[] = [];
    for (const segment of result.segments) {
      if (segment.type === 'text') {
        const repaired = repairLeaks(segment.text);
        if (repaired.repaired) {
          options.onDrop?.({ kind: 'leak', detail: `removed ${repaired.leakCount} block(s)` });
        }
        if (repaired.text) {
          parts.push({ type: 'text', text: repaired.text });
        }
        continue;
      }
      const part = toToolPart(segment.call);
      if (part) {
        parts.push(part);
      }
    }
    return parts;
  };

  return {
    feed(chunk: string): InlineStreamPart[] {
      return toParts(decoder.push(chunk));
    },
    flush(): InlineStreamPart[] {
      return toParts(decoder.flush());
    },
  };
}

/** provider 流转换器 */
export type ProviderStreamTransform = TransformStream<LanguageModelV3StreamPart, LanguageModelV3StreamPart>;

/** 工具调用完成后的 finishReason */
const TOOL_CALL_FINISH: LanguageModelV3FinishReason = { unified: 'tool-calls', raw: 'tool_calls' };

/**
 * 创建 provider 流转换
 *
 * @param options 方言与工具名集合
 * @returns 流转换器
 */
export function createInlineProviderStreamTransform(
  options: InlineStreamDecoderOptions,
): ProviderStreamTransform {
  const decoder = createInlineStreamDecoder(options);
  let textSeq = 0;
  let activeTextId: string | null = null;
  let emittedCalls = 0;

  /** 关闭当前文本段 */
  const closeText = (controller: TransformStreamDefaultController<LanguageModelV3StreamPart>): void => {
    if (activeTextId) {
      controller.enqueue({ type: 'text-end', id: activeTextId });
      activeTextId = null;
    }
  };

  /** 输出文本（必要时开新段） */
  const emitText = (
    controller: TransformStreamDefaultController<LanguageModelV3StreamPart>,
    text: string,
  ): void => {
    if (!text) {
      return;
    }
    if (!activeTextId) {
      textSeq += 1;
      activeTextId = `inline-text-${textSeq}`;
      controller.enqueue({ type: 'text-start', id: activeTextId });
    }
    controller.enqueue({ type: 'text-delta', id: activeTextId, delta: text });
  };

  /** 输出解码片段 */
  const emitParts = (
    controller: TransformStreamDefaultController<LanguageModelV3StreamPart>,
    parts: InlineStreamPart[],
  ): void => {
    for (const part of parts) {
      if (part.type === 'text') {
        emitText(controller, part.text);
        continue;
      }
      closeText(controller);
      emittedCalls += 1;
      controller.enqueue({
        type: 'tool-call',
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        input: JSON.stringify(part.input),
      });
    }
  };

  return new TransformStream<LanguageModelV3StreamPart, LanguageModelV3StreamPart>({
    transform(part, controller) {
      if (part.type === 'text-start') {
        return;
      }
      if (part.type === 'text-delta') {
        emitParts(controller, decoder.feed(part.delta));
        return;
      }
      if (part.type === 'text-end') {
        emitParts(controller, decoder.flush());
        closeText(controller);
        return;
      }
      if (part.type === 'finish') {
        emitParts(controller, decoder.flush());
        closeText(controller);
        controller.enqueue(emittedCalls > 0 ? { ...part, finishReason: TOOL_CALL_FINISH } : part);
        return;
      }
      controller.enqueue(part);
    },
    flush(controller) {
      emitParts(controller, decoder.flush());
      closeText(controller);
    },
  });
}

/**
 * 用模型中间件包装语言模型：流内文本协议 → 原生工具调用
 *
 * @param model 原始语言模型
 * @param options 方言与工具名集合
 * @returns 包装后的语言模型
 */
export function wrapModelWithInlineTools(
  model: LanguageModel,
  options: InlineStreamDecoderOptions,
): LanguageModel {
  if (typeof model === 'string') {
    throw new Error('内联工具协议需要具体语言模型实例');
  }
  if (model.specificationVersion !== 'v3') {
    throw new Error('内联工具协议仅支持 v3 语言模型');
  }
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: 'v3',
      // info 原生工具剥离：内联包装即能力边界（supportsTools=false 才会包装），
      // info SDK 协议路径（Anthropic/Gemini）不向端点注入原生 tools 参数
      transformParams: async ({ params }) => stripNativeToolsFromCallOptions(params),
      wrapStream: async ({ doStream }) => {
        const result = await doStream();
        return {
          ...result,
          stream: result.stream.pipeThrough(createInlineProviderStreamTransform(options)),
        };
      },
    },
  });
}
