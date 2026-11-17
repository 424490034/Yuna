/**
 * subagentWorkerStreamAdapter — 主线程侧 worker 子代理流适配器
 *
 * 职责：
 * - 把 worker 轮次事件（带单调序号）映射为既有子代理流消费点使用的事件形态；
 * - 工具执行仍在主线程完成（审批/暂停门/安全策略不绕过）；
 * - 首事件前失败可按调用方提供的回退工厂切回进程内路径，避免重复执行工具；
 * - 结果对象兼容 `await subStream` 的 steps/text/totalUsage/finishReason 读取。
 */

import { asSchema, type ModelMessage, type ToolSet } from 'ai';
import type { JSONSchema7 } from '@ai-sdk/provider';
import { redactCredentials } from '../../../core/credentialPatternsCore';
import { waitBeforeToolStart } from '../../../core/pause/pauseBoundary';
import type { SubagentRequestBudget } from '../subagentRequestBudgetCore';
import {
  degradeSubagentWorkerTask,
  runSubagentTurnViaWorker,
} from './subagentWorkerLifecycle';
import { isAbortLikeWorkerError, sanitizeWorkerError } from './workerErrorCore';
import { sanitizeWorkerPayload } from './workerPayloadCore';
import type {
  WorkerTurnEvent,
  WorkerTurnModelConfig,
  WorkerTurnOutcome,
  WorkerTurnToolCall,
  WorkerTurnToolDefinition,
  WorkerTurnToolModelOutput,
  WorkerTurnToolResult,
  WorkerTurnUsage,
} from './subagentWorkerTurnCore';

/** 适配后的事件（字段沿用既有流 part 读取路径） */
export interface WorkerSubagentStreamPart {
  /** 事件类型 */
  type:
    | 'text-delta'
    | 'reasoning-delta'
    | 'tool-call'
    | 'tool-result'
    | 'tool-error'
    | 'error';
  /** 文本增量 */
  text?: string;
  /** 思考增量 */
  delta?: string;
  /** 工具调用 id */
  toolCallId?: string;
  /** 工具名 */
  toolName?: string;
  /** 工具入参 */
  input?: unknown;
  /** 工具结果文本 */
  output?: string;
  /** 工具结果的模型可见内容（toModelOutput 转换结果） */
  modelOutput?: WorkerTurnToolModelOutput;
  /** 工具错误文本 */
  error?: Error;
  /** 是否工具错误 */
  isError?: boolean;
}

/** 适配后的流结果（兼容既有字段读取） */
export interface WorkerSubagentStreamResult {
  /** 步级用量（每步一项，含 usage 字段） */
  steps: Array<{ usage?: WorkerTurnUsage }>;
  /** 最终文本 */
  text: string;
  /** 汇总用量 */
  totalUsage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  /** 结束原因（沿用既有流结果口径） */
  finishReason: string;
  /** 是否因预算耗尽收尾（worker 路径专用标记） */
  budgetExhausted: boolean;
}

/** 可被 await 的流对象 */
export interface WorkerSubagentStream {
  /** 事件迭代器 */
  fullStream: AsyncIterable<WorkerSubagentStreamPart>;
  /** 与 Promise 的 then 兼容（供 `await subStream` 读取结果） */
  then<TResult1 = WorkerSubagentStreamResult, TResult2 = never>(
    onfulfilled?:
      | ((value: WorkerSubagentStreamResult) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2>;
  /** 与 Promise 的 catch 兼容 */
  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ): Promise<WorkerSubagentStreamResult | TResult>;
}

/** 主线程工具条目最小面 */
interface WorkerToolEntry {
  /** 工具描述 */
  description?: unknown;
  /** 入参 schema */
  inputSchema?: unknown;
  /** 是否需要审批（布尔或判定函数） */
  needsApproval?: unknown;
  /** 执行函数 */
  execute?: unknown;
  /** 把执行结果转为模型可见内容 */
  toModelOutput?: unknown;
}

/** 工具执行函数签名 */
type ToolExecuteFn = (
  input: unknown,
  options: { toolCallId?: string; abortSignal?: AbortSignal; messages?: unknown[] },
) => unknown;

/** 审批判定函数签名 */
type ToolNeedsApprovalFn = (input: unknown, context?: unknown) => unknown;

/** 工具输出转换函数签名 */
type ToolModelOutputFn = (options: {
  toolCallId: string;
  input: unknown;
  output: unknown;
}) => WorkerTurnToolModelOutput | Promise<WorkerTurnToolModelOutput>;

/** 注入式轮次执行器（默认真实 worker；单测可注入脚本化执行） */
export type WorkerTurnRunner = (input: {
  /** 事件上报 */
  emit: (event: WorkerTurnEvent) => void;
  /** 工具执行（主线程） */
  executeTool: (input: {
    call: WorkerTurnToolCall;
    step: number;
    signal: AbortSignal;
  }) => Promise<WorkerTurnToolResult>;
  /** 取消信号 */
  signal?: AbortSignal;
}) => Promise<WorkerTurnOutcome>;

/** 适配器入参 */
export interface CreateWorkerSubagentStreamInput {
  /** 轮次标识（建议使用任务 id，取消键一致） */
  turnId: string;
  /** 任务标识（复用已开启租约） */
  taskId: string;
  /** 会话标识（暂停门） */
  threadId: string;
  /** 模型配置（含凭证，仅内存传递） */
  model: WorkerTurnModelConfig;
  /** 初始消息 */
  messages: ModelMessage[];
  /** 最大步数 */
  maxSteps: number;
  /** 工具名（null 不限制） */
  toolNames: readonly string[] | null;
  /** 工具集（主线程执行，保留审批与暂停门包装） */
  tools: ToolSet | Record<string, unknown>;
  /** 请求预算 */
  requestBudget?: SubagentRequestBudget | null;
  /** 本轮前累计请求数 */
  priorRequests?: number;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 步级用量回调（失败轮补账用） */
  onStepUsage?: (usage: WorkerTurnUsage) => void;
  /** 首事件前失败时回退进程内流（可选；已产生事件后不再回退，避免重复执行工具） */
  fallback?: () => { fullStream: AsyncIterable<unknown> };
  /** 注入式轮次执行器（默认走真实 worker，仅供测试替换） */
  runTurn?: WorkerTurnRunner;
}

/** 工具输出转字符串 */
function stringifyToolOutput(output: unknown): string {
  if (typeof output === 'string') {
    return output;
  }
  if (output === undefined || output === null) {
    return '';
  }
  try {
    return JSON.stringify(output);
  } catch {
    return String(output);
  }
}

/** 错误文本脱敏 */
function sanitizeErrorMessage(error: unknown): string {
  return redactCredentials(error instanceof Error ? error.message : String(error)).text;
}

/** 校验并归一工具输出转换结果（非法形态返回 null，保留原始结果回灌） */
function normalizeToolModelOutput(value: unknown): WorkerTurnToolModelOutput | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const record = value as { type?: unknown; value?: unknown };
  if (record.type === 'text' && typeof record.value === 'string') {
    return { type: 'text', value: record.value };
  }
  if (record.type === 'json') {
    return { type: 'json', value: record.value };
  }
  return null;
}

/** 执行工具的模型视图转换（未提供或转换失败时返回 null，不改变工具执行结果） */
async function resolveToolModelOutput(
  entry: WorkerToolEntry,
  input: { call: WorkerTurnToolCall; output: unknown },
): Promise<WorkerTurnToolModelOutput | null> {
  if (typeof entry.toModelOutput !== 'function') {
    return null;
  }
  try {
    const converted = await (entry.toModelOutput as ToolModelOutputFn)({
      toolCallId: input.call.id,
      input: input.call.args,
      output: input.output,
    });
    return normalizeToolModelOutput(converted);
  } catch {
    return null;
  }
}

/** 构造保留结构化元数据的 worker 失败错误（消息前缀不覆盖原始分类字段） */
function buildWorkerFailureError(error: unknown): Error {
  const sanitized = sanitizeWorkerError(error);
  const wrapped: Error & {
    statusCode?: number;
    status?: number;
    code?: string | number;
  } = new Error(`子代理 worker 执行失败: ${sanitized.message}`, { cause: sanitized });
  wrapped.name = sanitized.name || 'Error';
  const meta = sanitized as Error & {
    statusCode?: number;
    status?: number;
    code?: string | number;
  };
  if (meta.statusCode !== undefined) {
    wrapped.statusCode = meta.statusCode;
  }
  if (meta.status !== undefined) {
    wrapped.status = meta.status;
  }
  if (meta.code !== undefined) {
    wrapped.code = meta.code;
  }
  return wrapped;
}

/** 判定是否为 schema 对象（Zod/Standard Schema/AI SDK Schema），避免误当裸 JSON */
function isSchemaLike(input: object): boolean {
  const record = input as {
    jsonSchema?: unknown;
    parse?: unknown;
    def?: unknown;
    _def?: unknown;
    _zod?: unknown;
    '~standard'?: unknown;
  };
  return (
    record.jsonSchema !== undefined ||
    typeof record.parse === 'function' ||
    record.def !== undefined ||
    record._def !== undefined ||
    record._zod !== undefined ||
    record['~standard'] !== undefined
  );
}

/** 解析工具入参 JSON Schema（兼容 AI SDK Schema、Zod/Standard Schema 与裸 JSON Schema） */
async function resolveToolJsonSchema(input: unknown): Promise<JSONSchema7 | null> {
  if (!input || (typeof input !== 'object' && typeof input !== 'function')) {
    return null;
  }
  // info 裸 JSON Schema：仅当不含 schema 对象标记时才直接使用
  if (typeof input === 'object' && !isSchemaLike(input)) {
    const record = input as { type?: unknown; properties?: unknown; $schema?: unknown };
    return record.type !== undefined || record.properties !== undefined || record.$schema !== undefined
      ? (record as unknown as JSONSchema7)
      : null;
  }
  const schema = asSchema(input as Parameters<typeof asSchema>[0]);
  const resolved = await Promise.resolve(schema.jsonSchema as JSONSchema7);
  return resolved ?? null;
}

/** 抽取工具定义（description + 入参 JSON Schema），过滤不可序列化 schema */
export async function collectWorkerToolDefinitions(
  tools: ToolSet | Record<string, unknown>,
  activeToolNames: readonly string[] | null,
): Promise<WorkerTurnToolDefinition[]> {
  const allowed = activeToolNames ? new Set(activeToolNames) : null;
  const definitions: WorkerTurnToolDefinition[] = [];
  for (const [name, raw] of Object.entries(tools)) {
    if (allowed && !allowed.has(name)) {
      continue;
    }
    const entry = raw as WorkerToolEntry | null;
    if (!entry || entry.inputSchema === undefined) {
      continue;
    }
    try {
      const jsonSchema = await resolveToolJsonSchema(entry.inputSchema);
      if (!jsonSchema) {
        continue;
      }
      definitions.push({
        name,
        description: typeof entry.description === 'string' ? entry.description : '',
        inputSchema: jsonSchema,
      });
    } catch {
      // info 无法序列化的工具跳过（worker 路径不暴露该工具，模型无法调用）
    }
  }
  return definitions;
}

/** 主线程工具执行器（审批 fail-closed，暂停门由调用方工具集包装） */
export function createWorkerToolExecutor(options: {
  tools: ToolSet | Record<string, unknown>;
  threadId?: string;
}): (input: {
  call: WorkerTurnToolCall;
  step: number;
  signal: AbortSignal;
}) => Promise<WorkerTurnToolResult> {
  return async (input) => {
    const entry = options.tools[input.call.name] as WorkerToolEntry | undefined;
    if (!entry) {
      return { output: `未知工具: ${input.call.name}`, isError: true };
    }
    // info 审批门保留：需要审批的工具在 worker 路径 fail-closed，绝不绕过
    if (entry.needsApproval !== undefined) {
      try {
        const needs =
          typeof entry.needsApproval === 'function'
            ? await (entry.needsApproval as ToolNeedsApprovalFn)(input.call.args)
            : entry.needsApproval;
        if (needs === true) {
          return {
            output: `工具「${input.call.name}」需要用户审批，worker 执行路径按安全策略拒绝执行`,
            isError: true,
          };
        }
      } catch {
        return {
          output: `工具「${input.call.name}」审批判定异常，按安全策略拒绝执行`,
          isError: true,
        };
      }
    }
    if (typeof entry.execute !== 'function') {
      return { output: `工具「${input.call.name}」不可执行`, isError: true };
    }
    try {
      await waitBeforeToolStart({
        ...(options.threadId ? { threadId: options.threadId } : {}),
        ...(input.signal ? { signal: input.signal } : {}),
      });
      const rawOutput = await (entry.execute as ToolExecuteFn)(input.call.args, {
        toolCallId: input.call.id,
        abortSignal: input.signal,
      });
      const modelOutput = await resolveToolModelOutput(entry, {
        call: input.call,
        output: rawOutput,
      });
      const result: WorkerTurnToolResult = {
        output: stringifyToolOutput(rawOutput),
        ...(modelOutput ? { modelOutput } : {}),
      };
      // info 工具结果跨线程必须可 structuredClone：嵌套函数剔除，失败回明确错误
      try {
        return sanitizeWorkerPayload(result);
      } catch (error) {
        return {
          output: `工具「${input.call.name}」结果无法跨线程序列化: ${sanitizeErrorMessage(error)}`,
          isError: true,
        };
      }
    } catch (error) {
      return {
        output: sanitizeErrorMessage(error),
        isError: true,
      };
    }
  };
}

/** 汇总量累加器 */
interface UsageAccumulator {
  /** 输入 token */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 总 token */
  totalTokens: number;
}

/** 累加单步用量 */
function accumulateUsage(target: UsageAccumulator, usage: WorkerTurnUsage): void {
  target.inputTokens += usage.inputTokens;
  target.outputTokens += usage.outputTokens;
  target.totalTokens += usage.totalTokens ?? usage.inputTokens + usage.outputTokens;
}

/** 构造可 await 的流对象（单次消费事件，事件同时分发给 part 队列与结果汇总） */
function buildStream(input: {
  events: AsyncIterable<WorkerTurnEvent>;
  outcome: Promise<WorkerTurnOutcome>;
  onStepUsage?: (usage: WorkerTurnUsage) => void;
}): WorkerSubagentStream {
  const steps: Array<{ usage?: WorkerTurnUsage }> = [];
  const total: UsageAccumulator = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  const parts = createQueue<WorkerSubagentStreamPart>();
  let currentUsage: WorkerTurnUsage | undefined;

  const resultPromise = (async (): Promise<WorkerSubagentStreamResult> => {
    try {
      for await (const event of input.events) {
        if (event.type === 'step-start') {
          currentUsage = undefined;
        } else if (event.type === 'usage') {
          currentUsage = event.usage;
          accumulateUsage(total, event.usage);
          input.onStepUsage?.(event.usage);
        } else if (event.type === 'step-end') {
          // info 步级用量补齐 AI SDK 兼容字段，主线程缓存腿汇总按 cachedTokens 读取
          steps.push({
            usage: currentUsage
              ? {
                  ...currentUsage,
                  cachedTokens: currentUsage.cachedTokens ?? currentUsage.cacheReadTokens ?? 0,
                  cachedWriteTokens:
                    currentUsage.cachedWriteTokens ?? currentUsage.cacheWriteTokens ?? 0,
                }
              : undefined,
          });
        }
        const part = mapEventToPart(event);
        if (part) {
          parts.push(part);
        }
      }
      const outcome = await input.outcome;
      // info 取消语义与进程内一致：中止轮以 AbortError 结束，由调用方归类为「用户中断」
      if (outcome.status === 'stopped') {
        const abort = new Error('子代理轮次已取消');
        abort.name = 'AbortError';
        parts.end(abort);
        throw abort;
      }
      parts.end();
      return {
        steps,
        text: outcome.text,
        totalUsage: {
          inputTokens: total.inputTokens,
          outputTokens: total.outputTokens,
          totalTokens: total.totalTokens,
        },
        finishReason: outcome.status === 'budget-exhausted' ? 'tool-calls' : 'stop',
        budgetExhausted: outcome.status === 'budget-exhausted',
      };
    } catch (error) {
      parts.end(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  })();

  // info 调用方可能只消费 fullStream 而不 await 结果：挂空处理避免未处理拒绝逃逸
  void resultPromise.catch(() => undefined);

  return {
    fullStream: parts.iterate(),
    then: (onfulfilled, onrejected) => resultPromise.then(onfulfilled, onrejected),
    catch: (onrejected) => resultPromise.catch(onrejected),
  };
}

/** 单个 worker 事件映射为主线程流 part */
function mapEventToPart(event: WorkerTurnEvent): WorkerSubagentStreamPart | null {
  switch (event.type) {
    case 'text-delta':
      return { type: 'text-delta', text: event.delta, delta: event.delta };
    case 'reasoning-delta':
      return { type: 'reasoning-delta', delta: event.delta, text: event.delta };
    case 'tool-start':
      return {
        type: 'tool-call',
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        input: event.args,
      };
    case 'tool-end':
      return event.isError
        ? {
            type: 'tool-error',
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            output: event.output,
            // info 失败原因同步到 error：UI 轨迹/抽屉/transcript 统一读取该字段
            error: new Error(event.output),
            ...(event.modelOutput ? { modelOutput: event.modelOutput } : {}),
            isError: true,
          }
        : {
            type: 'tool-result',
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            output: event.output,
            ...(event.modelOutput ? { modelOutput: event.modelOutput } : {}),
            isError: false,
          };
    default:
      return null;
  }
}

/** 队列（单生产者 / 单消费者） */
interface StreamQueue<T> {
  /** 入队 */
  push(item: T): void;
  /** 结束入队 */
  end(error?: Error): void;
  /** 消费迭代器 */
  iterate(): AsyncIterable<T>;
}

/** 创建队列 */
function createQueue<T>(): StreamQueue<T> {
  const items: T[] = [];
  let ended = false;
  let failure: Error | undefined;
  let wake: (() => void) | undefined;

  const notify = (): void => {
    const resolve = wake;
    wake = undefined;
    resolve?.();
  };

  return {
    push(item) {
      if (ended) {
        return;
      }
      items.push(item);
      notify();
    },
    end(error) {
      if (ended) {
        return;
      }
      ended = true;
      failure = error;
      notify();
    },
    iterate() {
      return (async function* (): AsyncIterable<T> {
        for (;;) {
          if (items.length > 0) {
            yield items.shift() as T;
            continue;
          }
          if (ended) {
            if (failure) {
              throw failure;
            }
            return;
          }
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
        }
      })();
    },
  };
}

/**
 * 创建 worker 子代理流。
 * worker 首事件前失败时（握手/建连）按 fallback 回退；已产生事件后失败直接抛出明确错误。
 */
export function createWorkerSubagentStream(
  input: CreateWorkerSubagentStreamInput,
): WorkerSubagentStream {
  const queue = createQueue<WorkerTurnEvent>();
  let emittedAny = false;
  let aborted = false;
  // info 工具执行器两条路径共用（审批 fail-closed + 暂停门 + 结果脱敏）
  const executeTool = createWorkerToolExecutor({
    tools: input.tools,
    threadId: input.threadId,
  });
  // info 仅在已产生可见产出 / 已完成模型步时禁止回退，避免重复执行工具与重复计费
  const emit = (event: WorkerTurnEvent): void => {
    if (
      event.type === 'text-delta' ||
      event.type === 'reasoning-delta' ||
      event.type === 'tool-start' ||
      event.type === 'tool-end' ||
      event.type === 'step-end' ||
      event.type === 'usage'
    ) {
      emittedAny = true;
    }
    queue.push(event);
  };
  const outcome = input.runTurn
    ? input.runTurn({ emit, executeTool, ...(input.signal ? { signal: input.signal } : {}) })
    : runSubagentTurnViaWorker({
        taskId: input.taskId,
        turnId: input.turnId,
        threadId: input.threadId,
        request: {
          messages: input.messages,
          maxSteps: input.maxSteps,
          toolNames: input.toolNames,
          model: input.model,
          ...(input.requestBudget !== undefined ? { requestBudget: input.requestBudget } : {}),
          ...(input.priorRequests !== undefined ? { priorRequests: input.priorRequests } : {}),
        },
        bridge: { executeTool },
        ...(input.signal ? { signal: input.signal } : {}),
        onEvent: emit,
      });

  // info worker 轮次结束：关闭事件队列；未产生任何事件且提供回退时切换进程内路径
  outcome.then(
    (result) => {
      // info 中止轮不得回退（否则会重跑用户已取消的任务）
      if (result.status === 'stopped') {
        aborted = true;
      }
      queue.end();
    },
    (error: unknown) => {
      // info 失败经队列传播：有回退且未产生事件时由回退包装切换进程内路径；
      // info 保留错误名与 statusCode/code/cause，主线程账户池轮换分类不丢证据
      const safe = buildWorkerFailureError(error);
      if (
        safe.name === 'AbortError' ||
        input.signal?.aborted === true ||
        isAbortLikeWorkerError(error)
      ) {
        aborted = true;
      }
      // info 非中止失败标记任务降级：后续轮次不再把同一任务送回 worker
      if (!aborted && !input.runTurn) {
        degradeSubagentWorkerTask(input.taskId, safe.message);
      }
      queue.end(safe);
    },
  );

  const stream = buildStream({
    events: queue.iterate(),
    outcome,
    ...(input.onStepUsage ? { onStepUsage: input.onStepUsage } : {}),
  });
  if (!input.fallback) {
    return stream;
  }

  // info 回退包装：首事件前失败则透明切换到进程内流（进程内 streamText 运行时同样可 await）
  const fallbackStream = (): WorkerSubagentStream =>
    (input.fallback?.() ?? stream) as unknown as WorkerSubagentStream;
  return wrapWithFallback(stream, fallbackStream, () => emittedAny || aborted);
}

/** 组合 worker 流与回退流（回退仅允许在首事件之前） */
function wrapWithFallback(
  primary: WorkerSubagentStream,
  fallback: () => WorkerSubagentStream,
  hasEmitted: () => boolean,
): WorkerSubagentStream {
  // info 回退流只创建一次：迭代与结果读取共用同一实例，避免重复发起模型调用
  let activeFallback: WorkerSubagentStream | null = null;
  const getFallback = (): WorkerSubagentStream => {
    if (!activeFallback) {
      activeFallback = fallback();
    }
    return activeFallback;
  };
  const resultPromise = (async (): Promise<WorkerSubagentStreamResult> => {
    try {
      return await primary;
    } catch (error) {
      if (hasEmitted()) {
        throw error;
      }
      return await getFallback();
    }
  })();

  // info 调用方可能只消费 fullStream 而不 await 结果：挂空处理避免未处理拒绝逃逸
  void resultPromise.catch(() => undefined);

  const fullStream = (async function* (): AsyncIterable<WorkerSubagentStreamPart> {
    try {
      for await (const part of primary.fullStream) {
        yield part;
      }
      return;
    } catch (error) {
      if (hasEmitted()) {
        throw error;
      }
    }
    for await (const part of getFallback().fullStream) {
      yield part;
    }
  })();

  return {
    fullStream,
    then: (onfulfilled, onrejected) => resultPromise.then(onfulfilled, onrejected),
    catch: (onrejected) => resultPromise.catch(onrejected),
  };
}
