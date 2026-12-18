/**
 * cordisLanguageModelStream — 桥流面转换。
 *
 * 官方 StreamChunk → ai-sdk LanguageModelV3 流事件三段式契约：
 * text/reasoning 懒 start（block-start/首 delta 触发，block-end 或 finish 收尾）、
 * 工具调用 id 全链一致（空 id 回退 call_<index>）、name 迟到补名、
 * 多段参数拼接、block-end 直接提交时补发完整三段、独立 usage 缓存、
 * 终态失败事实先以 error 事件透出再下发 finish。
 */
import type { LanguageModelV3FinishReason, LanguageModelV3StreamPart, LanguageModelV3Usage } from '@ai-sdk/provider';

import { AiRuntimeError } from './types';
import type { CordisLlmFailure, CordisLlmStreamChunk } from './cordisLlmBridgeTypes';
import { mapUsage } from './cordisLanguageModelRequest';

/** 桥标签（错误消息前缀） */
export const BRIDGE_LABEL = 'CordisModel';

/** 文本/思考流段 id（单段流，全链路一致） */
const TEXT_PART_ID = 'text-0';
const REASONING_PART_ID = 'reasoning-0';

/** 工具调用增量累积形态（index → 累积） */
interface PendingToolCall {
  /** 已放行的流 id（空 id 回退后固化，保证三段一致） */
  id: string;
  /** 已知工具名（迟到补名） */
  name: string;
  /** 参数 JSON 文本累积 */
  arguments: string;
  /** 三段式是否已开场 */
  started: boolean;
}

/** 官方 finish.kind → ai-sdk finish reason */
export function mapFinishReason(kind: string): LanguageModelV3FinishReason {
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
 * message/code/status，对话层只能看到「error 且零产出」并误判为空停静默重试。
 *
 * @param failure 终态失败事实
 * @param provider provider 路由 id
 * @param model 模型 id
 * @returns 带失败事实的宿主错误
 */
export function failureToRuntimeError(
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

/** 把流异常归一为宿主错误（插件路由失败不叠加宿主重试） */
export function toStreamError(error: unknown, provider: string, model: string): AiRuntimeError {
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

/** 判定值是否为普通记录（流内 block 载荷守卫） */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 流转换上下文（路由身份 + 中止信号 + 展示名） */
export interface CordisStreamConvertContext {
  /** provider 路由 id */
  provider: string;
  /** 模型 id */
  model: string;
  /** provider 展示名（finish 元数据用） */
  providerDisplayName: string;
  /** 调用方中止信号 */
  abortSignal?: AbortSignal;
}

/**
 * 官方 StreamChunk 流 → ai-sdk 流事件流
 *
 * @param chunks 官方流片段源
 * @param ctx 转换上下文
 * @returns ai-sdk 流事件序列
 */
export async function* convertCordisStream(
  chunks: AsyncIterable<CordisLlmStreamChunk>,
  ctx: CordisStreamConvertContext,
): AsyncGenerator<LanguageModelV3StreamPart> {
  // info 工具调用增量（index → 累积；补名与入参聚合）
  const pendingCalls = new Map<number, PendingToolCall>();
  // info 文本/思考段懒 start 状态：block-start 或首个 delta 前发 start
  let textStarted = false;
  let reasoningStarted = false;
  // info 独立 usage chunk 缓存（finish 终态兜底用量）
  let lastUsage: LanguageModelV3Usage | undefined;
  // info stream-start 开场（AI SDK 流契约首事件）
  yield { type: 'stream-start', warnings: [] };
  try {
    for await (const chunk of chunks) {
      switch (chunk.type) {
        case 'block-start': {
          // info text/reasoning 段开场补懒 start；工具段仅登记占位不提前开场
          if (chunk.blockType === 'text' && !textStarted) {
            yield { type: 'text-start', id: TEXT_PART_ID };
            textStarted = true;
          } else if (chunk.blockType === 'reasoning' && !reasoningStarted) {
            yield { type: 'reasoning-start', id: REASONING_PART_ID };
            reasoningStarted = true;
          } else if (chunk.blockType === 'tool-call' && !pendingCalls.has(chunk.index)) {
            pendingCalls.set(chunk.index, { id: '', name: '', arguments: '', started: false });
          }
          break;
        }
        case 'text-delta': {
          if (!textStarted) {
            yield { type: 'text-start', id: TEXT_PART_ID };
            textStarted = true;
          }
          yield { type: 'text-delta', id: TEXT_PART_ID, delta: chunk.text };
          break;
        }
        case 'reasoning-delta': {
          if (!reasoningStarted) {
            yield { type: 'reasoning-start', id: REASONING_PART_ID };
            reasoningStarted = true;
          }
          yield { type: 'reasoning-delta', id: REASONING_PART_ID, delta: chunk.text };
          break;
        }
        case 'tool-call-delta': {
          const current = pendingCalls.get(chunk.index) ?? {
            id: '',
            name: '',
            arguments: '',
            started: false,
          };
          // info 开场后 id 固化不改（AI SDK 要求 start/delta/end id 全链一致）
          if (!current.started && chunk.id) {
            current.id = chunk.id;
          }
          if (chunk.name) {
            current.name = chunk.name;
          }
          if (chunk.argumentsDelta) {
            if (!current.started) {
              // info 首个参数增量即开场；空 id 回退 call_<index> 保证全链一致
              current.id = current.id || `call_${chunk.index}`;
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
          const block = isRecord(chunk.block) ? chunk.block : undefined;
          if (block?.type === 'text' || block?.type === 'reasoning') {
            // info 文本/思考收尾：已开场补 end；未开场且携带内容时补发完整三段
            const isText = block.type === 'text';
            const started = isText ? textStarted : reasoningStarted;
            const partId = isText ? TEXT_PART_ID : REASONING_PART_ID;
            const text = typeof block.text === 'string' ? block.text : '';
            if (started) {
              yield { type: isText ? 'text-end' : 'reasoning-end', id: partId };
              if (isText) {
                textStarted = false;
              } else {
                reasoningStarted = false;
              }
            } else if (text.length > 0) {
              yield { type: isText ? 'text-start' : 'reasoning-start', id: partId };
              yield { type: isText ? 'text-delta' : 'reasoning-delta', id: partId, delta: text };
              yield { type: isText ? 'text-end' : 'reasoning-end', id: partId };
            }
            break;
          }
          if (block?.type === 'tool-call') {
            const pending = pendingCalls.get(chunk.index);
            const payloadId = typeof block.id === 'string' && block.id ? block.id : undefined;
            const payloadName = typeof block.name === 'string' && block.name ? block.name : undefined;
            // info 已开场沿用放行 id 保证一致；未开场时载荷 id 优先、空 id 回退序号
            const toolCallId = pending?.started
              ? pending.id
              : (payloadId ?? pending?.id ?? `call_${chunk.index}`);
            const toolName = payloadName ?? pending?.name ?? '';
            // info 官方工具入参可为 JSON 串（arguments）或对象（input）：统一折算 JSON 文本
            const rawInput = block.arguments !== undefined ? block.arguments : block.input;
            const input =
              typeof rawInput === 'string' ? rawInput : JSON.stringify(rawInput ?? {});
            if (pending?.started) {
              yield { type: 'tool-input-end', id: toolCallId };
            } else {
              yield { type: 'tool-input-start', id: toolCallId, toolName };
              yield { type: 'tool-input-end', id: toolCallId };
            }
            yield { type: 'tool-call', toolCallId, toolName, input };
            pendingCalls.delete(chunk.index);
          }
          break;
        }
        case 'usage': {
          // info 独立 usage chunk 先到时缓存，finish 终态兜底
          lastUsage = mapUsage(chunk.usage);
          break;
        }
        case 'finish': {
          if (textStarted) {
            yield { type: 'text-end', id: TEXT_PART_ID };
            textStarted = false;
          }
          if (reasoningStarted) {
            yield { type: 'reasoning-end', id: REASONING_PART_ID };
            reasoningStarted = false;
          }
          // info 终态失败事实必须先以错误事件透出：只发 finish 会让对话层看到
          //      「error 且零产出」并按空停静默重试（真实原因永久不可见）
          //      调用方主动中止（signal 已 abort）不算失败，交给中止链路收口
          const failure = chunk.reason?.failure;
          const kind = chunk.reason?.kind ?? 'stop';
          const abortedByCaller = ctx.abortSignal?.aborted === true;
          if (failure && (kind === 'error' || (kind === 'aborted' && !abortedByCaller))) {
            yield { type: 'error', error: failureToRuntimeError(failure, ctx.provider, ctx.model) };
          }
          yield {
            type: 'finish',
            usage: lastUsage ?? mapUsage(undefined),
            finishReason: mapFinishReason(kind),
            providerMetadata: { cordis: { provider: ctx.providerDisplayName } },
          };
          break;
        }
        default:
          break;
      }
    }
  } catch (error) {
    // info 插件路由错误归一 AiRuntimeError（retryable=false：插件路由失败不进回退链重试）
    throw toStreamError(error, ctx.provider, ctx.model);
  }
}
