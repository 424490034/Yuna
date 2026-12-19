/**
 * subagentWorkerTurnCore — worker 侧子代理执行循环（纯逻辑层）
 *
 * 循环由 worker 线程驱动：每一步在 worker 内发起模型调用（流式增量经 emit 上报），
 * 工具执行仍由主线程通过 RPC 完成，审批/权限/安全策略保留在主线程工具执行器内。
 *
 * 步预算复用 subagentBudgetCore 的软预算 / 强制收尾语义；请求预算复用
 * subagentRequestBudgetCore 的通知 / 强制收尾 / 硬停阶梯。
 * 循环本身不依赖 AI SDK 与 Electron，便于单测与跨线程复用。
 */

import type { AssistantModelMessage, ModelMessage, ToolModelMessage } from 'ai';
import type { ProviderOptions } from '@ai-sdk/provider-utils';
import type { JSONSchema7 } from '@ai-sdk/provider';
import type { AIAssistantRuntimeConfig } from '../../../core/types';
import type { SubagentRequestBudget } from '../subagentRequestBudgetCore';
import {
  buildSubagentRequestBudgetNotice,
  buildSubagentRequestWrapUpInstruction,
  evaluateSubagentRequestBudget,
  type SubagentRequestBudgetState,
} from '../subagentRequestBudgetCore';
import {
  buildSubagentBudgetNotice,
  buildSubagentFinalStepInstruction,
  resolveSubagentStepBudget,
  shouldForceSubagentFinalStep,
  shouldInjectSubagentBudgetNotice,
  type SubagentStepBudget,
} from '../subagentBudgetCore';

/** 循环内消息（AI SDK 纯数据形态，可跨线程结构化克隆） */
export type WorkerTurnMessage = ModelMessage;

/** 模型返回的工具调用 */
export interface WorkerTurnToolCall {
  /** 调用 id */
  id: string;
  /** 工具名 */
  name: string;
  /** 调用参数 */
  args: unknown;
}

/** 工具定义（从主线程工具集序列化而来） */
export interface WorkerTurnToolDefinition {
  /** 工具名 */
  name: string;
  /** 工具描述 */
  description: string;
  /** 入参 JSON Schema */
  inputSchema: JSONSchema7;
}

/** 生成参数（与进程内 streamText 同口径的采样 / 思考配置） */
export interface WorkerTurnGeneration {
  /** 采样温度 */
  temperature?: number;
  /** 输出上限 */
  maxOutputTokens?: number;
  /** provider 专属选项（思考档位等） */
  providerOptions?: ProviderOptions;
  /** 停止序列 */
  stopSequences?: string[];
}

/** 单步用量（跨线程纯数据） */
export interface WorkerTurnUsage {
  /** 输入 token */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 总 token */
  totalTokens?: number;
  /** 缓存读取 token */
  cacheReadTokens?: number;
  /** 缓存写入 token */
  cacheWriteTokens?: number;
  /** 缓存读取 token（AI SDK 兼容字段，值与 cacheReadTokens 一致） */
  cachedTokens?: number;
  /** 缓存写入 token（AI SDK 兼容字段，值与 cacheWriteTokens 一致） */
  cachedWriteTokens?: number;
}

/** 单步模型结果 */
export interface WorkerTurnModelStepResult {
  /** 本步文本 */
  text: string;
  /** 本步工具调用（空表示模型已收尾） */
  toolCalls: WorkerTurnToolCall[];
  /** 结束原因（透传，不参与判定） */
  finishReason?: string;
  /** 本步用量 */
  usage?: WorkerTurnUsage;
}

/** 模型增量回调 */
export interface WorkerTurnDelta {
  /** 增量类型 */
  type: 'text' | 'reasoning';
  /** 增量文本 */
  text: string;
}

/** 工具结果的模型可见内容（跨线程纯数据） */
export type WorkerTurnToolModelOutput =
  | { type: 'text'; value: string }
  | { type: 'json'; value: unknown };

/** 工具执行结果 */
export interface WorkerTurnToolResult {
  /** 结果文本（界面/轨迹展示口径） */
  output: string;
  /** 是否失败 */
  isError?: boolean;
  /** 模型可见内容（主线程 toModelOutput 转换结果；缺省按文本回灌） */
  modelOutput?: WorkerTurnToolModelOutput;
}

/** worker 内模型桥（模型调用在 worker 本地完成） */
export interface WorkerTurnModelBridge {
  /** 单步模型调用（forceTextOnly 时禁用工具逼出文本报告） */
  modelStep(input: {
    messages: WorkerTurnMessage[];
    step: number;
    activeToolNames: readonly string[] | null;
    forceTextOnly: boolean;
    signal: AbortSignal;
    onDelta: (delta: WorkerTurnDelta) => void;
  }): Promise<WorkerTurnModelStepResult>;
}

/** 主线程工具执行桥（经 RPC 转发） */
export interface WorkerTurnToolBridge {
  /** 单次工具执行 */
  executeTool(input: {
    call: WorkerTurnToolCall;
    step: number;
    signal: AbortSignal;
  }): Promise<WorkerTurnToolResult>;
}

/** 循环使用的完整宿主桥 */
export interface WorkerTurnHostBridge extends WorkerTurnModelBridge, WorkerTurnToolBridge {}

/** worker 模型执行配置（凭证只存在于内存消息中，禁止落日志/磁盘） */
export interface WorkerTurnModelConfig {
  /** 模型运行时配置（含凭证） */
  runtimeConfig: AIAssistantRuntimeConfig;
  /** 系统提示词 */
  systemPrompt: string;
  /** 工具定义 */
  toolDefinitions: WorkerTurnToolDefinition[];
  /** 传输开关快照（主线程解析结果；worker 不读设置存储） */
  transport?: AIAssistantRuntimeConfig['transportOverrides'];
  /** 生成参数 */
  generation?: WorkerTurnGeneration;
  /** 上游 provider 钉住键（worker 内调用前校验，禁止静默跨 provider） */
  pinnedProviderKey?: string;
  /** 上游 provider 钉住厂商（同厂商账户池轮换放行依据） */
  pinnedVendorId?: string;
  /** 是否处于账户池轮换上下文（同厂商放行） */
  pinnedAccountPoolRotation?: boolean;
}

/** 循环请求（worker 入口接收的任务描述） */
export interface WorkerTurnRequest {
  /** 初始消息 */
  messages: WorkerTurnMessage[];
  /** 最大步数 */
  maxSteps: number;
  /** 可用工具名（null 表示不限制） */
  toolNames?: readonly string[] | null;
  /** worker 内模型执行配置 */
  model: WorkerTurnModelConfig;
  /** 请求预算阶梯（null 表示关闭） */
  requestBudget?: SubagentRequestBudget | null;
  /** 本轮开始前的累计模型请求数（跨轮续跑预算用） */
  priorRequests?: number;
}

/** 循环事件 */
export type WorkerTurnEvent =
  | { type: 'turn-start'; maxSteps: number }
  | { type: 'step-start'; step: number }
  | { type: 'text-delta'; step: number; delta: string }
  | { type: 'reasoning-delta'; step: number; delta: string }
  | { type: 'usage'; step: number; usage: WorkerTurnUsage }
  | { type: 'step-end'; step: number; text: string; toolCalls: number }
  | { type: 'tool-start'; step: number; toolCallId: string; toolName: string; args: unknown }
  | {
      type: 'tool-end';
      step: number;
      toolCallId: string;
      toolName: string;
      isError: boolean;
      output: string;
      modelOutput?: WorkerTurnToolModelOutput;
    }
  | { type: 'turn-end'; status: WorkerTurnStatus; steps: number };

/** 循环终态 */
export type WorkerTurnStatus = 'done' | 'stopped' | 'budget-exhausted';

/** 循环产出 */
export interface WorkerTurnOutcome {
  /** 终态 */
  status: WorkerTurnStatus;
  /** 已完成步数 */
  steps: number;
  /** 最终文本（最后一步文本） */
  text: string;
}

/** 循环入参 */
export interface RunWorkerTurnInput {
  /** 任务请求 */
  request: WorkerTurnRequest;
  /** 宿主桥 */
  bridge: WorkerTurnHostBridge;
  /** 事件上报 */
  emit: (event: WorkerTurnEvent) => void;
  /** 取消信号 */
  signal: AbortSignal;
}

/** 夹取步数上限（非法回退 1） */
function normalizeMaxSteps(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 1;
  }
  return Math.max(1, Math.floor(value));
}

/** 构造 assistant 消息（文本 + 工具调用，符合 AI SDK 消息骨架） */
function buildAssistantMessage(
  text: string,
  toolCalls: WorkerTurnToolCall[],
): AssistantModelMessage | null {
  const content: AssistantModelMessage['content'] = [];
  if (text) {
    content.push({ type: 'text', text });
  }
  for (const call of toolCalls) {
    content.push({
      type: 'tool-call',
      toolCallId: call.id,
      toolName: call.name,
      input: call.args,
    });
  }
  if (content.length === 0) {
    return null;
  }
  return { role: 'assistant', content };
}

/** 构造工具结果消息（优先使用主线程 toModelOutput 转换后的模型视图） */
function buildToolMessage(input: {
  toolCallId: string;
  toolName: string;
  output: string;
  isError: boolean;
  modelOutput?: WorkerTurnToolModelOutput;
}): ToolModelMessage {
  // info 有 toModelOutput 结果时按 text/json 回灌，缺失时保持原有文本/错误文本语义
  const output = (
    input.modelOutput?.type === 'text'
      ? { type: 'text' as const, value: input.modelOutput.value }
      : input.modelOutput?.type === 'json'
        ? { type: 'json' as const, value: input.modelOutput.value }
        : input.isError
          ? { type: 'error-text' as const, value: input.output }
          : { type: 'text' as const, value: input.output }
  ) as Extract<ToolModelMessage['content'][number], { type: 'tool-result' }>['output'];
  return {
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        toolCallId: input.toolCallId,
        toolName: input.toolName,
        output,
      },
    ],
  };
}

/**
 * 执行 worker 侧子代理循环。
 *
 * 与进程内循环的关键语义保持一致：
 * - 软预算到点后在请求尾部追加收尾通知；
 * - 最后一步禁用工具并强制输出文本报告；
 * - 请求预算按通知 → 强制收尾 → 硬停三阶推进；
 * - 模型不再返回工具调用即正常结束；
 * - 取消信号在中途任意步骤返回 stopped。
 */
export async function runWorkerTurn(input: RunWorkerTurnInput): Promise<WorkerTurnOutcome> {
  const maxSteps = normalizeMaxSteps(input.request.maxSteps);
  const budget: SubagentStepBudget | null = resolveSubagentStepBudget(maxSteps);
  const messages: WorkerTurnMessage[] = [...input.request.messages];
  const toolNames = input.request.toolNames ?? null;
  const requestBudget = input.request.requestBudget ?? null;
  const requestState: SubagentRequestBudgetState = {
    noticeSent: false,
    wrapUpSent: false,
    hardStopSent: false,
  };
  const priorRequests = Math.max(0, Math.trunc(input.request.priorRequests ?? 0));
  let lastText = '';
  let step = 0;

  input.emit({ type: 'turn-start', maxSteps });

  for (step = 0; step < maxSteps; step += 1) {
    if (input.signal.aborted) {
      input.emit({ type: 'turn-end', status: 'stopped', steps: step });
      return { status: 'stopped', steps: step, text: lastText };
    }
    // info 请求预算：硬停先于模型调用，避免继续消耗额度
    const requestStage = evaluateSubagentRequestBudget(
      priorRequests + step,
      requestBudget,
      requestState,
    );
    if (requestStage === 'hard-stop') {
      requestState.hardStopSent = true;
      input.emit({ type: 'turn-end', status: 'budget-exhausted', steps: step });
      return { status: 'budget-exhausted', steps: step, text: lastText };
    }
    // info 强制收尾阶：注入收尾指令并禁用工具（与进程内 prepareStep 同义）
    let forceTextOnly = shouldForceSubagentFinalStep(step, budget);
    if (requestStage === 'force-wrap-up' && requestBudget) {
      requestState.wrapUpSent = true;
      messages.push({
        role: 'user',
        content: buildSubagentRequestWrapUpInstruction(priorRequests + step, requestBudget),
      });
      forceTextOnly = true;
    } else if (requestStage === 'notice' && requestBudget) {
      requestState.noticeSent = true;
      messages.push({
        role: 'user',
        content: buildSubagentRequestBudgetNotice(priorRequests + step, requestBudget),
      });
    }
    // info 步预算：最后一步禁用工具并注入最终报告指令
    if (forceTextOnly && budget) {
      messages.push({ role: 'user', content: buildSubagentFinalStepInstruction(step, budget) });
    } else if (shouldInjectSubagentBudgetNotice(step, budget) && budget) {
      messages.push({ role: 'user', content: buildSubagentBudgetNotice(step, budget) });
    }
    input.emit({ type: 'step-start', step });
    const result = await input.bridge.modelStep({
      messages: [...messages],
      step,
      activeToolNames: forceTextOnly ? [] : toolNames,
      forceTextOnly,
      signal: input.signal,
      onDelta: (delta) => {
        if (delta.type === 'text') {
          input.emit({ type: 'text-delta', step, delta: delta.text });
          return;
        }
        input.emit({ type: 'reasoning-delta', step, delta: delta.text });
      },
    });
    if (input.signal.aborted) {
      input.emit({ type: 'turn-end', status: 'stopped', steps: step });
      return { status: 'stopped', steps: step, text: lastText };
    }
    if (result.usage) {
      input.emit({ type: 'usage', step, usage: result.usage });
    }
    lastText = result.text;
    // info assistant 消息需携带工具调用骨架，下一步模型才能看到完整历史
    const assistantMessage = buildAssistantMessage(result.text, result.toolCalls);
    if (assistantMessage) {
      messages.push(assistantMessage);
    }
    input.emit({ type: 'step-end', step, text: result.text, toolCalls: result.toolCalls.length });
    if (result.toolCalls.length === 0) {
      const steps = step + 1;
      input.emit({ type: 'turn-end', status: 'done', steps });
      return { status: 'done', steps, text: lastText };
    }
    let yielded = false;
    for (const call of result.toolCalls) {
      if (input.signal.aborted) {
        input.emit({ type: 'turn-end', status: 'stopped', steps: step });
        return { status: 'stopped', steps: step, text: lastText };
      }
      // info yield 为终止提交：执行后立即结束本轮（与进程内 hasToolCall('yield') 同义）
      if (call.name === 'yield') {
        yielded = true;
      }
      input.emit({
        type: 'tool-start',
        step,
        toolCallId: call.id,
        toolName: call.name,
        args: call.args,
      });
      const toolResult = await input.bridge.executeTool({
        call,
        step,
        signal: input.signal,
      });
      messages.push(
        buildToolMessage({
          toolCallId: call.id,
          toolName: call.name,
          output: toolResult.output,
          isError: toolResult.isError === true,
          ...(toolResult.modelOutput ? { modelOutput: toolResult.modelOutput } : {}),
        }),
      );
      input.emit({
        type: 'tool-end',
        step,
        toolCallId: call.id,
        toolName: call.name,
        isError: toolResult.isError === true,
        output: toolResult.output,
        ...(toolResult.modelOutput ? { modelOutput: toolResult.modelOutput } : {}),
      });
    }
    if (yielded) {
      const steps = step + 1;
      input.emit({ type: 'turn-end', status: 'done', steps });
      return { status: 'done', steps, text: lastText };
    }
  }

  // info 步数耗尽仍有工具调用：以受限终态结束（由调用方决定是否补充报告）
  input.emit({ type: 'turn-end', status: 'budget-exhausted', steps: step });
  return { status: 'budget-exhausted', steps: step, text: lastText };
}
