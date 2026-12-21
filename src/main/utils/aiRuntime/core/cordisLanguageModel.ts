/**
 * cordisLanguageModel — DSH 插件模型 → ai-sdk LanguageModelV3 桥。
 *
 * 插件经官方 dsh llm 服务注册 provider 路由（`ctx.llm.registerAdapter`），
 * 宿主会话选中插件贡献的模型（条目 id 形如 `plm-<provider>:<modelId>`）时，
 * 对话轮把生成请求转回插件路由。官方生成唯一入口是 `ctx.llm.stream(options)`
 * （GenerateOptions：provider/model/messages 必填），产出 StreamChunk 流。
 * 本桥把 ai-sdk LanguageModelV3 调用参数映射为官方 GenerateOptions、
 * 把 StreamChunk 流适配回 ai-sdk 流事件，供 IDE 对话轮、judge、压缩等
 * 调用方零改动消费。
 *
 * 口径：请求面映射（工具声明/选择、思考档位解析与提前校验、采样参数含 stop、
 * 会话路由经 providerOptions.cordis）；消息面转换（system
 * 位置、附件落库、工具结果块展开）；流面三段式契约（懒 start/end、工具
 * id 全链一致、独立 usage 缓存、终态失败先透出再 finish）。
 * llm 服务未挂载：抛 AiRuntimeError（插件路由失败无备选语义）。
 */
import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3Content,
  LanguageModelV3FinishReason,
  LanguageModelV3StreamPart,
  LanguageModelV3StreamResult,
  LanguageModelV3Usage,
} from '@ai-sdk/provider';

import { AiRuntimeError } from './types';
import {
  getCordisLlmStreamSource,
  type CordisLlmStreamChunk,
  type CordisLlmStreamOptions,
} from './cordisLlmBridgeTypes';
import {
  convertTools,
  isToolChoiceNone,
  resolveCordisThinkingLevel,
  resolveRequestedEffort,
  resolveSupportedEffort,
} from './cordisLanguageModelRequest';
import { convertPromptMessages } from './cordisLanguageModelMessages';
import {
  BRIDGE_LABEL,
  convertCordisStream,
  toStreamError,
  type CordisStreamConvertContext,
} from './cordisLanguageModelStream';

/** 判定值是否为普通记录（providerOptions.cordis 守卫） */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** AsyncIterable 流 → ReadableStream（ai-sdk v3 stream 字段要求 ReadableStream 形态） */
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

/** 逐块读尽流（doGenerate 聚合用） */
async function collectStreamParts(
  stream: ReadableStream<LanguageModelV3StreamPart>,
): Promise<LanguageModelV3StreamPart[]> {
  const parts: LanguageModelV3StreamPart[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    parts.push(value);
  }
  return parts;
}

/**
 * 创建 cordis 插件模型的 ai-sdk 语言模型实例
 *
 * @param provider cordis llm provider 路由 id（`plm-` 前缀解析后的 provider 段）
 * @param model cordis 模型 id（GenerateOptions.model 口径）
 * @param providerDisplayName provider 展示名（finish 元数据用）
 * @returns LanguageModelV3 实例
 */
export function createCordisLanguageModel(
  provider: string,
  model: string,
  providerDisplayName: string,
): LanguageModelV3 {
  return {
    specificationVersion: 'v3',
    provider: BRIDGE_LABEL,
    modelId: `${provider}:${model}`,
    supportedUrls: {},

    async doStream(options: LanguageModelV3CallOptions): Promise<LanguageModelV3StreamResult> {
      const source = getCordisLlmStreamSource();
      if (!source) {
        throw new AiRuntimeError(
          'cordis-llm-missing',
          `[${BRIDGE_LABEL}/${provider}] 插件 LLM 服务未挂载，无法使用模型 ${model}`,
          '插件 LLM 服务未挂载',
          false,
        );
      }
      const providerOptions = isRecord(options.providerOptions) ? options.providerOptions : undefined;
      // info ai-sdk prompt → 官方消息契约（system 位置、附件、工具结果绑定）
      const { systemParts, messages } = await convertPromptMessages(options.prompt, provider, model);
      // info 会话路由（sessionId/purpose）由调用方经 providerOptions.cordis 传入
      const routeRecord = isRecord(providerOptions?.cordis) ? providerOptions.cordis : {};
      const sessionId = typeof routeRecord.sessionId === 'string' ? routeRecord.sessionId : undefined;
      const purpose = typeof routeRecord.purpose === 'string' ? routeRecord.purpose : undefined;
      // info 工具声明映射：provider 工具跳过、deferLoading 保真、空面不下发
      let tools = convertTools(options.tools);
      // info 工具选择：none 整面撤下（官方无强制契约）；required/指定工具保持声明面
      if (isToolChoiceNone(options.toolChoice)) {
        tools = undefined;
      }
      // info 档位解析（openai/google/budget 折算/旧 thinkingEffort 优先级）与提前校验
      // info 插件主链经 providerOptions.cordis.thinkingLevel 传宿主档位（含显式 off/max）；
      //      其余调用方回落官方 providerOptions 档位表达，再按模型声明能力折算
      const requestedEffort =
        typeof routeRecord.thinkingLevel === 'string'
          ? resolveCordisThinkingLevel(routeRecord.thinkingLevel)
          : resolveRequestedEffort(providerOptions);
      const effort = await resolveSupportedEffort(
        requestedEffort,
        source.resolveModelInfo,
        provider,
        model,
        options.abortSignal,
      );
      const streamOptions: CordisLlmStreamOptions = {
        provider,
        model,
        ...(systemParts.length > 0 ? { system: systemParts.join('\n\n') } : {}),
        messages,
        ...(tools ? { tools } : {}),
        ...(effort !== undefined ? { reasoningEffort: effort } : {}),
        ...(typeof options.maxOutputTokens === 'number' ? { maxTokens: options.maxOutputTokens } : {}),
        ...(typeof options.temperature === 'number' ? { temperature: options.temperature } : {}),
        ...(options.stopSequences && options.stopSequences.length > 0 ? { stop: [...options.stopSequences] } : {}),
        ...(sessionId !== undefined ? { sessionId } : {}),
        ...(purpose !== undefined ? { purpose } : {}),
        ...(options.abortSignal ? { signal: options.abortSignal } : {}),
      };

      let chunks: AsyncIterable<CordisLlmStreamChunk>;
      try {
        chunks = source.stream(streamOptions);
      } catch (error) {
        throw toStreamError(error, provider, model);
      }
      // info 流面转换（三段式/懒 start/usage 缓存/失败透出）收口在流模块
      const convertCtx: CordisStreamConvertContext = {
        provider,
        model,
        providerDisplayName,
        ...(options.abortSignal ? { abortSignal: options.abortSignal } : {}),
      };
      return {
        stream: asyncIterableToStream(convertCordisStream(chunks, convertCtx)),
      };
    },

    // info 官方 stream 是唯一生成入口：doGenerate 消费流聚合拼装（judge/压缩等非流式调用方复用）
    async doGenerate(options: LanguageModelV3CallOptions) {
      const streamResult = await this.doStream(options);
      const parts = await collectStreamParts(streamResult.stream);
      const content: LanguageModelV3Content[] = [];
      let finish: LanguageModelV3FinishReason | undefined;
      let usage: LanguageModelV3Usage | undefined;
      /** 流内错误事件（终态失败事实已归一，非流式调用方据此抛出真实原因） */
      let streamError: unknown;
      for (const part of parts) {
        switch (part.type) {
          case 'text-delta': {
            const text = part.delta;
            const last = content[content.length - 1];
            if (last?.type === 'text') {
              last.text += text;
            } else {
              content.push({ type: 'text', text });
            }
            break;
          }
          case 'reasoning-delta': {
            const text = part.delta;
            const last = content[content.length - 1];
            if (last?.type === 'reasoning') {
              last.text += text;
            } else {
              content.push({ type: 'reasoning', text });
            }
            break;
          }
          case 'tool-call':
            content.push({
              type: 'tool-call',
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              input: part.input,
            });
            break;
          case 'error':
            streamError = part.error;
            break;
          case 'finish':
            finish = part.finishReason;
            usage = part.usage;
            break;
          default:
            break;
        }
      }
      // info 官方流是唯一生成入口：终态失败按错误上抛，非流式调用方拿到真实原因
      if (streamError !== undefined) {
        throw streamError instanceof Error
          ? streamError
          : new AiRuntimeError(
              'cordis-stream-failed',
              `[${BRIDGE_LABEL}/${provider}] 插件模型 ${model} 生成失败`,
              String(streamError),
              false,
            );
      }
      return {
        content,
        finishReason: finish ?? { unified: 'stop', raw: undefined },
        usage:
          usage ?? {
            inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 0, text: 0, reasoning: 0 },
          },
        warnings: [],
        // info 插件路由无 HTTP 响应语义：空 headers
        headers: {},
      };
    },
  };
}
