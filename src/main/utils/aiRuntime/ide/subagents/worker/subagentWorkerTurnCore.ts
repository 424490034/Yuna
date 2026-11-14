/**
 * subagentWorkerTurnCore — worker 侧子代理执行循环（纯逻辑层）
 *
 * 循环由 worker 线程驱动：每一步通过宿主桥调用模型（单步）并执行工具调用，
 * 步预算复用 subagentBudgetCore 的软预算 / 强制收尾语义；
 * 事件按发生顺序通过 emit 上报（turn/step/tool），取消由 AbortSignal 贯穿。
 *
 * 宿主桥（modelStep / executeTool）由主线程通过 RPC 提供，循环本身不依赖 AI SDK。
 */

import {
  buildSubagentBudgetNotice,
  buildSubagentFinalStepInstruction,
  resolveSubagentStepBudget,
  shouldForceSubagentFinalStep,
  shouldInjectSubagentBudgetNotice,
  type SubagentStepBudget,
} from '../subagentBudgetCore';

/** 循环内消息（跨线程可结构化克隆的纯数据形态） */
export interface WorkerTurnMessage {
  /** 角色 */
  role: 'system' | 'user' | 'assistant' | 'tool';
  /** 文本内容 */
  content: string;
  /** 工具调用 id（tool 角色） */
  toolCallId?: string;
  /** 工具名（tool 角色） */
  toolName?: string;
}

/** 模型返回的工具调用 */
export interface WorkerTurnToolCall {
  /** 调用 id */
  id: string;
  /** 工具名 */
  name: string;
  /** 调用参数 */
  args: unknown;
}

/** 单步模型结果 */
export interface WorkerTurnModelStepResult {
  /** 本步文本 */
  text: string;
  /** 本步工具调用（空表示模型已收尾） */
  toolCalls: WorkerTurnToolCall[];
  /** 结束原因（透传，不参与判定） */
  finishReason?: string;
}

/** 工具执行结果 */
export interface WorkerTurnToolResult {
  /** 结果文本 */
  output: string;
  /** 是否失败 */
  isError?: boolean;
}

/** 宿主桥（主线程实现，经 RPC 暴露给 worker） */
export interface WorkerTurnHostBridge {
  /** 单步模型调用（forceTextOnly 时禁用工具逼出文本报告） */
  modelStep(input: {
    messages: WorkerTurnMessage[];
    step: number;
    activeToolNames: readonly string[] | null;
    forceTextOnly: boolean;
    signal: AbortSignal;
  }): Promise<WorkerTurnModelStepResult>;
  /** 单次工具执行 */
  executeTool(input: {
    call: WorkerTurnToolCall;
    step: number;
    signal: AbortSignal;
  }): Promise<WorkerTurnToolResult>;
}

/** 循环请求（worker 入口接收的任务描述） */
export interface WorkerTurnRequest {
  /** 初始消息 */
  messages: WorkerTurnMessage[];
  /** 最大步数 */
  maxSteps: number;
  /** 可用工具名（null 表示不限制） */
  toolNames?: readonly string[] | null;
}

/** 循环事件 */
export type WorkerTurnEvent =
  | { type: 'turn-start'; maxSteps: number }
  | { type: 'step-start'; step: number }
  | { type: 'step-end'; step: number; text: string; toolCalls: number }
  | { type: 'tool-start'; step: number; toolCallId: string; toolName: string }
  | { type: 'tool-end'; step: number; toolCallId: string; isError: boolean }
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

/**
 * 执行 worker 侧子代理循环。
 *
 * 与进程内循环的关键语义保持一致：
 * - 软预算到点后在请求尾部追加收尾通知；
 * - 最后一步禁用工具并强制输出文本报告；
 * - 模型不再返回工具调用即正常结束；
 * - 取消信号在中途任意步骤返回 stopped。
 */
export async function runWorkerTurn(input: RunWorkerTurnInput): Promise<WorkerTurnOutcome> {
  const maxSteps = normalizeMaxSteps(input.request.maxSteps);
  const budget: SubagentStepBudget | null = resolveSubagentStepBudget(maxSteps);
  const messages: WorkerTurnMessage[] = [...input.request.messages];
  const toolNames = input.request.toolNames ?? null;
  let lastText = '';
  let step = 0;

  input.emit({ type: 'turn-start', maxSteps });

  for (step = 0; step < maxSteps; step += 1) {
    if (input.signal.aborted) {
      input.emit({ type: 'turn-end', status: 'stopped', steps: step });
      return { status: 'stopped', steps: step, text: lastText };
    }
    // info 强制收尾步：禁用工具并注入最终报告指令（复用步预算语义）
    const forceTextOnly = shouldForceSubagentFinalStep(step, budget);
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
    });
    if (input.signal.aborted) {
      input.emit({ type: 'turn-end', status: 'stopped', steps: step });
      return { status: 'stopped', steps: step, text: lastText };
    }
    lastText = result.text;
    if (result.text) {
      messages.push({ role: 'assistant', content: result.text });
    }
    input.emit({ type: 'step-end', step, text: result.text, toolCalls: result.toolCalls.length });
    if (result.toolCalls.length === 0) {
      const steps = step + 1;
      input.emit({ type: 'turn-end', status: 'done', steps });
      return { status: 'done', steps, text: lastText };
    }
    for (const call of result.toolCalls) {
      if (input.signal.aborted) {
        input.emit({ type: 'turn-end', status: 'stopped', steps: step });
        return { status: 'stopped', steps: step, text: lastText };
      }
      input.emit({ type: 'tool-start', step, toolCallId: call.id, toolName: call.name });
      const toolResult = await input.bridge.executeTool({
        call,
        step,
        signal: input.signal,
      });
      messages.push({
        role: 'tool',
        content: toolResult.output,
        toolCallId: call.id,
        toolName: call.name,
      });
      input.emit({
        type: 'tool-end',
        step,
        toolCallId: call.id,
        isError: toolResult.isError === true,
      });
    }
  }

  // info 步数耗尽仍有工具调用：以受限终态结束（由调用方决定是否补充报告）
  input.emit({ type: 'turn-end', status: 'budget-exhausted', steps: step });
  return { status: 'budget-exhausted', steps: step, text: lastText };
}
