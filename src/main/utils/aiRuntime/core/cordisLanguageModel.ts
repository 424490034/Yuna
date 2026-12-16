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
 *   - 流事件形态：stream-start 开场；text/reasoning 懒 start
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
  type CordisLlmContentBlock,
  type CordisLlmFailure,
  type CordisLlmRequestMessage,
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

/**
 * 官方 finish.failure → 宿主错误（官方 LlmError.fromFailure 等价）
 *
 * 官方把适配器失败归一成终态 finish 的 failure 事实，宿主若只取 kind 会丢掉
 * message/code/status，对话层只能看到「error 且零产出」并误判为空停静默重试，
 * 用户永远看不到真实失败原因。
 *
 * @param failure 终态失败事实
 * @param provider provider 路由 id
 * @param model 模型 id
 * @returns 带失败事实的宿主错误
 */
function failureToRuntimeError(
  failure: CordisLlmFailure,
  provider: string,
  model: string,
): AiRuntimeError {
  // info 诊断明细保留机器码/状态码/请求标识，界面主文案用 provider 给的说明
  const details: string[] = [`code=${failure.code}`];
  if (failure.status !== undefined) {
    details.push(`status=${failure.status}`);
  }
  if (failure.requestId) {
    details.push(`requestId=${failure.requestId}`);
  }
  if (failure.offloadImages !== undefined) {
    details.push(`offloadImages=${failure.offloadImages}`);
  }
  const error = new AiRuntimeError(
    failure.code || 'cordis-stream-failed',
    failure.message || `[${BRIDGE_LABEL}/${provider}] 插件模型 ${model} 生成失败`,
    details.join(' '),
    // info 插件适配器自带账号轮换/重试策略，宿主不再叠加同路由重试
    false,
    failure.status,
    failure.providerRetryAfterMs,
  );
  // info 图片预算拒绝需要保留占位数量，供对话层执行最旧图片占位恢复
  if (
    typeof failure.offloadImages === 'number' &&
    Number.isSafeInteger(failure.offloadImages) &&
    failure.offloadImages > 0
  ) {
    Object.assign(error, { offloadImages: failure.offloadImages });
  }
  return error;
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

/** 把 ai-sdk 工具调用入参折算为官方 JSON 字符串 */
function stringifyToolInput(input: unknown): string {
  if (typeof input === 'string') {
    return input;
  }
  try {
    return JSON.stringify(input ?? {});
  } catch {
    return '{}';
  }
}

/** 判断工具结果输出是否表示执行失败 */
function isToolResultError(output: unknown): boolean {
  if (!output || typeof output !== 'object' || Array.isArray(output)) {
    return false;
  }
  const type = (output as Record<string, unknown>).type;
  return type === 'error-text' || type === 'error-json' || type === 'execution-denied';
}

/** 把 ai-sdk 工具结果输出折算为官方文本块内容 */
function toolResultOutputToText(output: unknown): string {
  if (typeof output === 'string') {
    return output;
  }
  if (output === undefined || output === null) {
    return '';
  }
  if (typeof output === 'object' && !Array.isArray(output)) {
    const record = output as Record<string, unknown>;
    const type = record.type;
    if ((type === 'text' || type === 'error-text') && typeof record.value === 'string') {
      return record.value;
    }
    if ((type === 'json' || type === 'error-json') && record.value !== undefined) {
      try {
        return JSON.stringify(record.value);
      } catch {
        return String(record.value);
      }
    }
    if (type === 'execution-denied') {
      return typeof record.reason === 'string' && record.reason.length > 0
        ? `工具执行被拒绝：${record.reason}`
        : '工具执行被拒绝';
    }
    if (type === 'content' && Array.isArray(record.value)) {
      const texts: string[] = [];
      for (const item of record.value) {
        if (!item || typeof item !== 'object') {
          continue;
        }
        const entry = item as Record<string, unknown>;
        if (entry.type === 'text' && typeof entry.text === 'string') {
          texts.push(entry.text);
        }
      }
      if (texts.length > 0) {
        return texts.join('\n');
      }
    }
  }
  try {
    return JSON.stringify(output);
  } catch {
    return String(output);
  }
}

/**
 * 把 ai-sdk prompt 转换为官方 GenerateOptions 消息契约
 *
 * 官方 LlmRuntime.forAdapter 对每条 assistant 消息读取 source.replayState，
 * pi-ai 转换层要求所有消息 content 为 ContentBlock 数组并读取 assistant.source /
 * tool.toolCallId / tool.source；缺失任一字段都会在适配器调用前直接抛 TypeError。
 *
 * @param prompt ai-sdk 提示消息列表
 * @param provider 目标 provider 路由 id
 * @param model 目标模型 id
 * @returns 顶层系统提示段与官方请求消息列表
 */
function convertPromptMessages(
  prompt: LanguageModelV3CallOptions['prompt'],
  provider: string,
  model: string,
): { systemParts: string[]; messages: CordisLlmRequestMessage[] } {
  const systemParts: string[] = [];
  const messages: CordisLlmRequestMessage[] = [];
  let messageIndex = 0;
  for (const message of prompt) {
    if (message.role === 'system') {
      // info system 消息内容为纯字符串（LanguageModelV3 契约），提升到顶层 system 字段
      systemParts.push(message.content);
      continue;
    }
    if (message.role === 'user') {
      const blocks: CordisLlmContentBlock[] = [];
      for (const part of message.content) {
        if (part.type === 'text' && part.text.length > 0) {
          blocks.push({ type: 'text', text: part.text });
        }
      }
      messages.push({ role: 'user', content: blocks });
      continue;
    }
    if (message.role === 'assistant') {
      const blocks: CordisLlmContentBlock[] = [];
      for (const part of message.content) {
        if (part.type === 'text') {
          if (part.text.length > 0) {
            blocks.push({ type: 'text', text: part.text });
          }
        } else if (part.type === 'reasoning') {
          if (part.text.length > 0) {
            blocks.push({ type: 'reasoning', text: part.text });
          }
        } else if (part.type === 'tool-call') {
          blocks.push({
            type: 'tool-call',
            id: part.toolCallId,
            name: part.toolName,
            arguments: stringifyToolInput(part.input),
          });
        }
      }
      messages.push({
        id: `host-assistant-${messageIndex}`,
        role: 'assistant',
        content: blocks,
        source: { kind: 'model', provider, model },
      });
      messageIndex += 1;
      continue;
    }
    // info tool 角色：每个 tool-result 片段生成一条官方 ToolResultMessage
    for (const part of message.content) {
      if (part.type !== 'tool-result') {
        continue;
      }
      const text = toolResultOutputToText(part.output);
      const isError = isToolResultError(part.output);
      messages.push({
        id: `host-tool-${messageIndex}-${part.toolCallId}`,
        role: 'tool',
        content: text.length > 0 ? [{ type: 'text', text }] : [],
        source: { kind: 'tool', callId: part.toolCallId },
        toolCallId: part.toolCallId,
        ...(isError ? { isError: true } : {}),
      });
      messageIndex += 1;
    }
    messageIndex += 1;
  }
  return { systemParts, messages };
}

/** 把流异常归一为宿主错误（插件路由失败不叠加宿主重试） */
function toStreamError(error: unknown, provider: string, model: string): AiRuntimeError {
  if (error instanceof AiRuntimeError) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  return new AiRuntimeError(
    'cordis-stream-failed',
    `[${BRIDGE_LABEL}/${provider}] 插件模型 ${model} 生成失败: ${message}`,
    message,
    false,
  );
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
      //      其余按官方 RequestMessage 契约转换（块数组内容 + 助手模型来源 + 工具结果绑定）
      const { systemParts, messages } = convertPromptMessages(options.prompt, provider, model);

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

      let chunks: AsyncIterable<CordisLlmStreamChunk>;
      try {
        chunks = source.stream(streamOptions);
      } catch (error) {
        throw toStreamError(error, provider, model);
      }
      /** 工具调用增量（index → 累积；补名与入参聚合） */
      const pendingCalls = new Map<number, PendingToolCall>();
      /** 文本/思考段懒 start 状态：首个 delta 前发 start */
      let textStarted = false;
      let reasoningStarted = false;
      /** 独立 usage chunk 缓存（finish chunk 缺用量时兜底） */
      let lastUsage: LanguageModelV3Usage | undefined;

      async function* iterate(): AsyncGenerator<LanguageModelV3StreamPart> {
        // info stream-start 开场（AI SDK 流契约首事件）
        yield { type: 'stream-start', warnings: [] };
        try {
          for await (const chunk of chunks) {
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
                // info 终态失败事实必须先以错误事件透出：只发 finish 会让对话层看到
                //      「error 且零产出」并按空停静默重试（真实原因永久不可见）
                //      调用方主动中止（signal 已 abort）不算失败，交给中止链路收口
                {
                  const failure = chunk.reason?.failure;
                  const kind = chunk.reason?.kind ?? 'stop';
                  const abortedByCaller = options.abortSignal?.aborted === true;
                  if (
                    failure &&
                    (kind === 'error' || (kind === 'aborted' && !abortedByCaller))
                  ) {
                    yield {
                      type: 'error',
                      error: failureToRuntimeError(failure, provider, model),
                    };
                  }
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
          throw toStreamError(error, provider, model);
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
