/**
 * cordisLanguageModel — DSH 插件模型 → ai-sdk LanguageModelV3 桥。
 *
 * 背景：插件经官方 dsh llm 服务注册 provider 路由（`ctx.llm.registerAdapter`），
 * 宿主会话若选中插件贡献的模型（条目 id 形如 `plm-<provider>:<modelId>`），
 * 对话轮须把生成请求转回插件路由。官方生成唯一入口是 `ctx.llm.stream(options)`
 * （GenerateOptions：provider/model/messages 必填），产出 StreamChunk 流
 * （block-start/text-delta/reasoning-delta/tool-call-delta/block-end/usage/finish）。
 * 本桥把 StreamChunk 流适配为 ai-sdk LanguageModelV3（doStream/doGenerate），
 * 供 modelFactory.createLanguageModel 的调用方（IDE 对话轮、judge、压缩）零改动消费。
 *
 * 口径：
 *   - 流事件形态对齐 nativeSseParser：stream-start 开场；text/reasoning 懒 start
 *     （首个 delta 前发 start，流末补 end）；工具按 tool-input-start/delta/end
 *     三段式 + 收尾完整 tool-call（AI SDK 要求 start/delta/end id 全链路一致）
 *   - 工具调用：tool-call-delta 仅在携带 name 时补名；block-end 提交完整 tool-call；
 *     入参兼容 JSON 串（arguments）与对象（input）两种官方实现形态
 *   - 思考：reasoning-delta → reasoning 流事件（懒 start/end 包裹）
 *   - 用量：usage chunk → LanguageModelV3Usage（缺省字段按 0 计）
 *   - finish：stop → stop；tool-calls → tool-calls；max-tokens → length；其余 → error
 *   - 非流式 doGenerate：消费 doStream 流聚合拼装（官方 stream 是唯一生成入口）
 *   - llm 服务未挂载：抛 AiRuntimeError（不进回退链重试；插件路由失败无备选语义）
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

import { AiRuntimeError } from '../core/types';
import {
  getCordisLlmStreamSource,
  type CordisLlmStreamChunk,
  type CordisLlmStreamOptions,
} from './cordisLlmBridgeTypes';

/** 桥标签（错误消息前缀） */
const BRIDGE_LABEL = 'CordisModel';

/** 文本/思考流段 id（单段流，全链路一致） */
const TEXT_PART_ID = 'text-0';
const REASONING_PART_ID = 'reasoning-0';

/** 官方 finish.kind → ai-sdk finish reason */
function mapFinishReason(kind: string): LanguageModelV3FinishReason {
  switch (kind) {
    case 'stop':
      return { unified: 'stop', raw: kind };
    case 'tool-calls':
      return { unified: 'tool-calls', raw: kind };
    case 'max-tokens':
      return { unified: 'length', raw: kind };
    default:
      // info aborted/error 与未知类别统一按 error（对话轮按失败处理并展示原因）
      return { unified: 'error', raw: kind };
  }
}

/** 官方 TokenUsage → ai-sdk 用量（字段缺失按 0 计，交由调用方记账兜底） */
function mapUsage(usage: Record<string, unknown> | undefined): LanguageModelV3Usage {
  const num = (v: unknown): number => (typeof v === 'number' && v >= 0 ? v : 0);
  const input = num(usage?.inputTokens);
  const output = num(usage?.outputTokens);
  return {
    inputTokens: {
      total: input,
      noCache: input,
      cacheRead: num(usage?.cacheReadTokens),
      cacheWrite: num(usage?.cacheWriteTokens),
    },
    outputTokens: { total: output, text: output, reasoning: 0 },
  };
}

/** 工具调用增量累积形态（index → 累积） */
interface PendingToolCall {
  id: string;
  name: string;
  arguments: string;
  started: boolean;
}

/** 完整 tool-call 流事件形态（StreamPart 联合成员的窄面，便于取 toolCallId） */
interface ToolCallStreamPart {
  type: 'tool-call';
  toolCallId: string;
  toolName: string;
  input: string;
}

/** 从官方 block-end 载荷构造完整 tool-call 流事件（入参双形态兼容） */
function buildToolCallPart(
  index: number,
  payload: { id?: string; name?: string; arguments?: unknown; input?: unknown },
  pending: PendingToolCall | undefined,
): ToolCallStreamPart {
  const toolCallId = payload.id ?? pending?.id ?? `call_${index}`;
  const toolName = payload.name ?? pending?.name ?? '';
  // info 官方工具入参可为 JSON 串（arguments）或对象（input）：统一折算 JSON 文本
  const rawInput = payload.arguments ?? payload.input ?? {};
  const inputText = typeof rawInput === 'string' ? rawInput : JSON.stringify(rawInput);
  return {
    type: 'tool-call',
    toolCallId,
    toolName,
    input: inputText,
  };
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
      // info ai-sdk prompt → 官方 GenerateOptions：system 提升为顶层 system 字段，
      //      其余按 role 平移为纯文本消息（官方 RequestMessage 消费面最小口径；
      //      工具调用历史以文本回放，插件 adapter 自行解析）
      const systemParts: string[] = [];
      const messages: CordisLlmStreamOptions['messages'] = [];
      for (const message of options.prompt) {
        if (message.role === 'system') {
          // info system 消息 content 为纯字符串（LanguageModelV3Message 契约）
          systemParts.push(message.content);
          continue;
        }
        const textParts: string[] = [];
        const toolTexts: string[] = [];
        for (const part of message.content) {
          if (part.type === 'text') {
            textParts.push(part.text);
          } else if (part.type === 'tool-call') {
            const call = part as unknown as { toolName?: string; input?: unknown };
            const inputText =
              typeof call.input === 'string' ? call.input : JSON.stringify(call.input ?? {});
            toolTexts.push(`[tool-call] ${call.toolName ?? ''}: ${inputText}`);
          } else if (part.type === 'tool-result') {
            const result = part as unknown as { output?: unknown };
            const outputText =
              typeof result.output === 'string' ? result.output : JSON.stringify(result.output ?? '');
            toolTexts.push(`[tool-result] ${outputText}`);
          }
        }
        const content = [...textParts, ...toolTexts].filter(Boolean).join('\n');
        if (message.role === 'user') {
          messages.push({ role: 'user', content });
        } else if (message.role === 'assistant') {
          messages.push({ role: 'assistant', content });
        } else {
          // info tool 角色结果并入 tool-result 文本（官方 GenerateOptions 无独立 tool role）
          messages.push({ role: 'tool', content });
        }
      }

      const streamOptions: CordisLlmStreamOptions = {
        provider,
        model,
        ...(systemParts.length > 0 ? { system: systemParts.join('\n\n') } : {}),
        messages,
        ...(options.abortSignal ? { signal: options.abortSignal } : {}),
        // info 思考档位透传（providerOptions.thinkingEffort 由 ai-sdk thinking 装配注入；
        //      未配置时官方按模型缺省档位）
        ...(typeof (options.providerOptions as Record<string, unknown> | undefined)?.thinkingEffort === 'string'
          ? {
              reasoningEffort: String(
                (options.providerOptions as Record<string, unknown>).thinkingEffort,
              ),
            }
          : {}),
      };

      const chunks = source.stream(streamOptions);
      /** 工具调用增量（index → 累积；补名与入参聚合） */
      const pendingCalls = new Map<number, PendingToolCall>();
      /** 文本/思考段懒 start 状态（对齐 nativeSseParser：首个 delta 前发 start） */
      let textStarted = false;
      let reasoningStarted = false;
      /** 独立 usage chunk 缓存（finish chunk 缺用量时兜底） */
      let lastUsage: LanguageModelV3Usage | undefined;

      async function* iterate(): AsyncGenerator<LanguageModelV3StreamPart> {
        // info stream-start 开场（AI SDK 流契约首事件）
        yield { type: 'stream-start', warnings: [] };
        try {
          for await (const chunk of chunks as AsyncIterable<CordisLlmStreamChunk>) {
            switch (chunk.type) {
              case 'text-delta':
                if (!textStarted) {
                  yield { type: 'text-start', id: TEXT_PART_ID };
                  textStarted = true;
                }
                yield { type: 'text-delta', id: TEXT_PART_ID, delta: chunk.text };
                break;
              case 'reasoning-delta':
                if (!reasoningStarted) {
                  yield { type: 'reasoning-start', id: REASONING_PART_ID };
                  reasoningStarted = true;
                }
                yield { type: 'reasoning-delta', id: REASONING_PART_ID, delta: chunk.text };
                break;
              case 'tool-call-delta': {
                const current = pendingCalls.get(chunk.index) ?? {
                  id: chunk.id,
                  name: '',
                  arguments: '',
                  started: false,
                };
                if (chunk.name) {
                  current.name = chunk.name;
                }
                if (chunk.argumentsDelta) {
                  if (!current.started) {
                    // info 首个参数增量即开三段式（AI SDK 要求 start/delta/end id 一致）
                    yield { type: 'tool-input-start', id: current.id, toolName: current.name };
                    current.started = true;
                  }
                  yield { type: 'tool-input-delta', id: current.id, delta: chunk.argumentsDelta };
                }
                current.arguments += chunk.argumentsDelta;
                pendingCalls.set(chunk.index, current);
                break;
              }
              case 'block-end': {
                const block = chunk.block as { type?: string } | undefined;
                if (block?.type === 'tool-call') {
                  const call = buildToolCallPart(
                    chunk.index,
                    block as { id?: string; name?: string; arguments?: unknown; input?: unknown },
                    pendingCalls.get(chunk.index),
                  );
                  if (pendingCalls.get(chunk.index)?.started) {
                    yield { type: 'tool-input-end', id: call.toolCallId };
                  }
                  yield call;
                  pendingCalls.delete(chunk.index);
                }
                break;
              }
              case 'usage': {
                // info 独立 usage chunk 先到时缓存，finish chunk 缺用量时兜底
                lastUsage = mapUsage(chunk.usage);
                break;
              }
              case 'finish':
                if (textStarted) {
                  yield { type: 'text-end', id: TEXT_PART_ID };
                }
                if (reasoningStarted) {
                  yield { type: 'reasoning-end', id: REASONING_PART_ID };
                }
                yield {
                  type: 'finish',
                  usage: chunk.usage ? mapUsage(chunk.usage) : (lastUsage ?? mapUsage(undefined)),
                  finishReason: mapFinishReason(chunk.reason?.kind ?? 'stop'),
                  providerMetadata: { cordis: { provider: providerDisplayName } },
                };
                break;
              default:
                // info block-start 宿主零消费：跳过
                break;
            }
          }
        } catch (error) {
          // info 插件路由错误归一 AiRuntimeError（retryable=false：插件路由失败不进回退链重试）
          throw new AiRuntimeError(
            'cordis-stream-failed',
            `[${BRIDGE_LABEL}/${provider}] 插件模型 ${model} 生成失败: ${error instanceof Error ? error.message : String(error)}`,
            error instanceof Error ? error.message : String(error),
            false,
          );
        }
      }
      return {
        stream: asyncIterableToStream(iterate()),
      };
    },

    // info 官方 stream 是唯一生成入口：doGenerate 消费流聚合拼装（judge/压缩等非流式调用方复用）
    async doGenerate(options: LanguageModelV3CallOptions) {
      const streamResult = await this.doStream(options);
      const parts = await collectStreamParts(streamResult.stream);
      const content: LanguageModelV3Content[] = [];
      let finish: LanguageModelV3FinishReason | undefined;
      let usage: LanguageModelV3Usage | undefined;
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
          case 'finish':
            finish = part.finishReason;
            usage = part.usage;
            break;
          default:
            break;
        }
      }
      return {
        content,
        finishReason: finish ?? { unified: 'stop', raw: undefined },
        usage: usage ?? {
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
