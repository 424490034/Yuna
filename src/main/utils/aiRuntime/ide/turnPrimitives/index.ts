/**
 * turnPrimitives — GoalRunner 后台执行原语
 * LLM 单轮请求 + 工具调用分发，与对话轮次生命周期解耦（无 UI 事件/构建器/审批交互）
 * 消费方：ideChatService 主对话轮（多步循环 + 工具集注入）；复用 aiRuntime 既有 createLanguageModel 基建
 */

import { stepCountIs, streamText } from 'ai';

import type { AIAssistantRuntimeConfig } from '../../core/types';
import { createLanguageModel } from '../../core/modelFactory';

/** LLM 单轮请求入参 */
export interface LlmRequestInput {
  /** 模型运行时配置（provider/apiKey/baseUrl/modelId） */
  config: AIAssistantRuntimeConfig;
  /** 系统提示词 */
  system: string;
  /** 用户提示词（GoalRunner 为整轮组装的独立 prompt） */
  prompt: string;
  /** 工具集（缺省纯文本轮） */
  tools?: Record<string, unknown>;
  /** 单轮内最大工具步数（传入后 SDK 自动执行工具并回灌结果，模型单轮内多步迭代） */
  maxSteps?: number;
  /** 文本增量回调（后台静默场景不传） */
  onChunk?: (delta: string) => void;
  /** 中止信号 */
  signal?: AbortSignal;
  /** 最大输出 token（缺省由 provider 默认） */
  maxOutputTokens?: number;
}

/** LLM 单轮请求结果 */
export interface LlmRequestResult {
  /** 聚合正文 */
  text: string;
  /** 工具调用清单（模型本轮发起的调用，跨步累计） */
  toolCalls: Array<{ name: string; input: Record<string, unknown> }>;
  /** 工具执行结果（多步循环时由 SDK 自动执行产出；单步模式无此字段） */
  toolResults?: ToolExecOutcome[];
  /** 输入 token 计量（跨步累计） */
  tokensIn: number;
  /** 输出 token 计量（跨步累计） */
  tokensOut: number;
}

/**
 * 从 usage 形状中提取 token 数（AI SDK usage 字段形态随版本有差异，做兜底读取）：
 * input 优先取 noCache（扣除缓存命中的全价计费口径）；无 noCache 明细时回落总量
 * @param usage finish 事件携带的 usage 对象
 */
function readUsageTokens(usage: unknown): { in: number; out: number } {
  const u = (usage ?? {}) as Record<string, unknown>;
  const readNum = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;
  // info AI SDK 嵌套明细形态（inputTokens/outputTokens 为对象含 total/noCache/cacheRead）与
  // info 扁平数值形态（promptTokens/completionTokens）双兼容
  const asTotal = (value: unknown): number => {
    if (value && typeof value === 'object') {
      return readNum((value as Record<string, unknown>).total);
    }
    return readNum(value);
  };
  const inputTotal = u.inputTokens ?? u.promptTokens;
  const inputObj =
    inputTotal && typeof inputTotal === 'object'
      ? (inputTotal as Record<string, unknown>)
      : undefined;
  const noCache = readNum(inputObj?.noCache);
  return {
    in:
      noCache > 0
        ? noCache
        : asTotal(inputTotal),
    out: asTotal(u.outputTokens ?? u.completionTokens),
  };
}

/**
 * 发起单轮 LLM 流式请求并聚合结果（无 UI 事件面，文本/工具调用/usage 全量返回）
 * @param input 请求入参
 */
export async function requestLlmTurn(
  input: LlmRequestInput,
): Promise<LlmRequestResult> {
  const model = createLanguageModel(input.config);
  const result = streamText({
    model,
    system: input.system,
    prompt: input.prompt,
    ...(input.tools ? { tools: input.tools as never } : {}),
    ...(input.maxSteps ? { stopWhen: stepCountIs(input.maxSteps) } : {}),
    ...(input.signal ? { abortSignal: input.signal } : {}),
    ...(input.maxOutputTokens
      ? { maxOutputTokens: input.maxOutputTokens }
      : {}),
    // info 重试由传输层 fetchWithTransportRetry 兜底，关闭 SDK 层重试防叠加（与 ideChatService 同口径）
    maxRetries: 0,
  });

  // info fullStream 单次消费：文本逐段聚合 + onChunk 回调、工具调用/结果跨步收集、finish 取 usage 累计
  let text = '';
  const toolCalls: Array<{ name: string; input: Record<string, unknown> }> = [];
  const toolResults: ToolExecOutcome[] = [];
  let tokensIn = 0;
  let tokensOut = 0;
  for await (const part of result.fullStream) {
    if (part.type === 'text-delta') {
      text += part.text;
      input.onChunk?.(part.text);
    }
    if (part.type === 'tool-call') {
      toolCalls.push({
        name: part.toolName,
        input: (part.input ?? {}) as Record<string, unknown>,
      });
    }
    if (part.type === 'tool-result') {
      const output = (part as unknown as { output?: unknown }).output;
      const textOut =
        typeof output === 'string'
          ? output
          : output === undefined || output === null
            ? ''
            : JSON.stringify(output);
      toolResults.push({ name: part.toolName, ok: true, result: textOut });
    }
    if (part.type === 'tool-error') {
      const errPart = part as unknown as { error?: unknown };
      toolResults.push({
        name: part.toolName,
        ok: false,
        result: `error: ${errPart.error instanceof Error ? errPart.error.message : String(errPart.error)}`,
      });
    }
    if (part.type === 'finish') {
      const tokens = readUsageTokens(part.totalUsage);
      tokensIn += tokens.in;
      tokensOut += tokens.out;
    }
  }
  return {
    text,
    toolCalls,
    ...(input.maxSteps && toolResults.length > 0 ? { toolResults } : {}),
    tokensIn,
    tokensOut,
  };
}

/** 工具调用分发入参 */
export interface ToolExecInput {
  /** 工具集（name → aiTool 定义，含 execute） */
  toolSet: Record<string, unknown>;
  /** 待执行调用清单 */
  calls: Array<{ name: string; input: Record<string, unknown> }>;
  /** 审批门（返回 reject 时不执行、结果为拒绝原因；缺省全放行） */
  gate?: (
    name: string,
    input: Record<string, unknown>,
  ) => { action: 'pass' | 'reject'; reason?: string };
}

/** 单个工具执行结果 */
export interface ToolExecOutcome {
  /** 工具名 */
  name: string;
  /** 是否成功 */
  ok: boolean;
  /** 模型可见结果文本 */
  result: string;
}

/**
 * 顺序执行工具调用并收集结果（单调用异常不中断批次；审批门短路）
 * @param input 分发入参
 */
export async function executeToolCalls(
  input: ToolExecInput,
): Promise<ToolExecOutcome[]> {
  const outcomes: ToolExecOutcome[] = [];
  for (const call of input.calls) {
    // info 审批门拒绝：不执行，拒绝原因作为结果回传模型
    const decision = input.gate?.(call.name, call.input) ?? { action: 'pass' as const };
    if (decision.action === 'reject') {
      outcomes.push({
        name: call.name,
        ok: false,
        result: `error: 工具调用被拒绝：${decision.reason ?? '未获授权'}`,
      });
      continue;
    }
    const entry = input.toolSet[call.name] as
      | { execute?: (args: Record<string, unknown>) => Promise<unknown> }
      | undefined;
    if (!entry || typeof entry.execute !== 'function') {
      outcomes.push({
        name: call.name,
        ok: false,
        result: `error: 未知工具 ${call.name}`,
      });
      continue;
    }
    try {
      const raw = await entry.execute(call.input);
      const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
      outcomes.push({ name: call.name, ok: true, result: text });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      outcomes.push({ name: call.name, ok: false, result: `error: ${message}` });
    }
  }
  return outcomes;
}
