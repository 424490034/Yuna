/**
 * subagentWorkerModelCore — worker 线程内的模型单步流式调用
 *
 * 复用现有纯 / 可注入核心：
 * - createLanguageModel 负责请求装配、协议适配与 SSE 解析；
 * - extractStepUsage 负责用量归一；
 * - redactCredentials 保证错误文本不含凭证片段。
 *
 * 该模块在 worker 线程运行，不直接持有工具执行能力：模型产出的工具调用
 * 由循环通过 RPC 交给主线程执行。
 */

import {
  jsonSchema,
  stepCountIs,
  streamText,
  tool,
  type ModelMessage,
  type ToolSet,
} from 'ai';
import { createLanguageModel } from '../../../core/modelFactory';
import { extractStepUsage } from '../../../core/usageObserver';
import { redactCredentials } from '../../../core/credentialPatternsCore';
import type { AIAssistantRuntimeConfig } from '../../../core/types';
import type {
  WorkerTurnDelta,
  WorkerTurnGeneration,
  WorkerTurnModelStepResult,
  WorkerTurnToolCall,
  WorkerTurnToolDefinition,
  WorkerTurnUsage,
} from './subagentWorkerTurnCore';

/** 模型单步调用入参 */
export interface WorkerModelStepInput {
  /** 模型运行时配置（含凭证，仅内存传递） */
  runtimeConfig: AIAssistantRuntimeConfig;
  /** 系统提示词 */
  systemPrompt: string;
  /** 对话消息 */
  messages: ModelMessage[];
  /** 工具定义 */
  toolDefinitions: WorkerTurnToolDefinition[];
  /** 本步可用工具名（null 表示不限制，空数组表示禁用工具） */
  activeToolNames: readonly string[] | null;
  /** 是否强制纯文本收尾 */
  forceTextOnly: boolean;
  /** 传输开关快照（主线程解析结果；缺省保持 worker 内设置解析） */
  transport?: AIAssistantRuntimeConfig['transportOverrides'];
  /** 生成参数 */
  generation?: WorkerTurnGeneration;
  /** 取消信号 */
  signal: AbortSignal;
  /** 增量回调 */
  onDelta: (delta: WorkerTurnDelta) => void;
}

/** 从流事件读取文本增量（兼容 delta/text 两种字段形态） */
function readStreamText(part: unknown): string {
  if (!part || typeof part !== 'object') {
    return '';
  }
  const record = part as { delta?: unknown; text?: unknown };
  if (typeof record.delta === 'string') {
    return record.delta;
  }
  return typeof record.text === 'string' ? record.text : '';
}

/** 将用量归一为跨线程纯数据（缺失字段回退 0） */
function normalizeUsage(usage: unknown): WorkerTurnUsage | undefined {
  if (!usage || typeof usage !== 'object') {
    return undefined;
  }
  const extracted = extractStepUsage({
    usage: usage as Parameters<typeof extractStepUsage>[0]['usage'],
  });
  if (!extracted) {
    return undefined;
  }
  return {
    inputTokens: extracted.inputTokens,
    outputTokens: extracted.outputTokens,
    totalTokens: extracted.totalTokens,
    cacheReadTokens: extracted.cachedTokens,
    cacheWriteTokens: extracted.cachedWriteTokens,
    // info AI SDK 兼容字段：主线程步级缓存腿汇总按 cachedTokens/cachedWriteTokens 读取
    cachedTokens: extracted.cachedTokens,
    cachedWriteTokens: extracted.cachedWriteTokens,
  };
}

/** 构造工具集（无 execute，仅用于让模型产生工具调用） */
function buildModelTools(
  definitions: WorkerTurnToolDefinition[],
  activeToolNames: readonly string[] | null,
): ToolSet | undefined {
  if (activeToolNames && activeToolNames.length === 0) {
    return undefined;
  }
  const allowed = activeToolNames ? new Set(activeToolNames) : null;
  const tools: Record<string, ReturnType<typeof tool>> = {};
  for (const definition of definitions) {
    if (allowed && !allowed.has(definition.name)) {
      continue;
    }
    tools[definition.name] = tool({
      description: definition.description,
      inputSchema: jsonSchema(definition.inputSchema),
    });
  }
  return Object.keys(tools).length > 0 ? (tools as ToolSet) : undefined;
}

/**
 * 把主线程传输开关快照并入运行时配置。
 * worker 线程读不到 IDE 设置存储，未携带快照时保持原配置不变。
 * @param runtimeConfig 原始运行时配置
 * @param transport 传输开关快照
 * @returns 合并后的运行时配置
 */
export function mergeTransportIntoRuntimeConfig(
  runtimeConfig: AIAssistantRuntimeConfig,
  transport: AIAssistantRuntimeConfig['transportOverrides'] | undefined,
): AIAssistantRuntimeConfig {
  if (!transport) {
    return runtimeConfig;
  }
  return { ...runtimeConfig, transportOverrides: transport };
}

/**
 * 执行一次 worker 内模型单步调用。
 * 流式增量即时回调，工具调用以纯数据返回，错误文本经凭证脱敏。
 */
export async function streamWorkerModelStep(
  input: WorkerModelStepInput,
): Promise<WorkerTurnModelStepResult> {
  const runtimeConfig = mergeTransportIntoRuntimeConfig(
    input.runtimeConfig,
    input.transport,
  );
  const model = createLanguageModel(runtimeConfig);
  const tools = input.forceTextOnly
    ? undefined
    : buildModelTools(input.toolDefinitions, input.activeToolNames);
  const generation = input.generation;
  try {
    const result = streamText({
      model,
      system: input.systemPrompt,
      messages: input.messages,
      ...(tools ? { tools, toolChoice: 'auto' as const } : {}),
      stopWhen: stepCountIs(1),
      abortSignal: input.signal,
      ...(generation?.temperature !== undefined ? { temperature: generation.temperature } : {}),
      ...(generation?.maxOutputTokens !== undefined
        ? { maxOutputTokens: generation.maxOutputTokens }
        : {}),
      ...(generation?.providerOptions ? { providerOptions: generation.providerOptions } : {}),
      ...(generation?.stopSequences ? { stopSequences: generation.stopSequences } : {}),
    });

    let text = '';
    const toolCalls: WorkerTurnToolCall[] = [];
    for await (const part of result.fullStream) {
      if (part.type === 'text-delta') {
        const delta = readStreamText(part);
        if (!delta) {
          continue;
        }
        text += delta;
        input.onDelta({ type: 'text', text: delta });
        continue;
      }
      if (part.type === 'reasoning-delta') {
        const delta = readStreamText(part);
        if (delta) {
          input.onDelta({ type: 'reasoning', text: delta });
        }
        continue;
      }
      if (part.type === 'tool-call') {
        toolCalls.push({
          id: part.toolCallId,
          name: part.toolName,
          args: part.input,
        });
        continue;
      }
      if (part.type === 'error') {
        throw part.error instanceof Error ? part.error : new Error(String(part.error));
      }
    }

    const usage = normalizeUsage(await result.usage);
    const finishReason = await result.finishReason;
    return {
      text,
      toolCalls,
      ...(finishReason ? { finishReason } : {}),
      ...(usage ? { usage } : {}),
    };
  } catch (error) {
    // info worker 侧错误文本先做凭证脱敏，避免密钥随错误帧回传主线程日志
    const message = redactCredentials(
      error instanceof Error ? error.message : String(error),
    ).text;
    const safe = new Error(message);
    safe.name = error instanceof Error && error.name ? error.name : 'Error';
    throw safe;
  }
}
