// info PTC（编程式工具调用）模式：把本轮最终工具集适配成官方 PTC 运行时的 tools 绑定，仅向模型暴露 run_code

import { asSchema, tool as aiTool, type ToolSet } from 'ai';
import { z } from 'zod';
import {
  renderToolsSdk,
  type ToolSdkSchema,
} from '@deepseek-ai/dsh-tool-registry-ptc';
import { getRootCtx } from '../plugins/cordis/cordisRuntime';
import {
  formatPtcCallLimitMessage,
  normalizePtcCallsPerMinute,
  resolvePtcCallAllowance,
} from './ptcBudgetCore';

/** 模型可见的编程入口工具名 */
export const PTC_RUN_CODE_TOOL_NAME = 'run_code';

/** PTC 运行时只允许直接调用编程入口的规则说明 */
export const PTC_ONLY_INSTRUCTION =
  '`run_code` is the only tool you can call directly — a tool call naming any other tool fails. Reach every tool the SDK declares below from inside the program.';

/** PTC 输出片段最小结构 */
interface PtcOutputLike {
  /** 片段类型 */
  type: 'text' | 'image';
  /** 文本内容（text 片段） */
  text?: string;
}

/** PTC 运行失败结构 */
interface PtcFailureLike {
  /** 失败分类 */
  kind: string;
  /** 模型可读诊断 */
  message: string;
}

/** PTC 运行结果最小结构 */
interface PtcResultLike {
  /** 展示输出 */
  output?: PtcOutputLike[];
  /** 返回值 */
  value?: unknown;
  /** 失败信息 */
  error?: PtcFailureLike;
}

/** 官方 PTC 运行时可调用面 */
export interface PtcRuntimeLike {
  /** 运行时程序格式（决定 SDK 说明与语法） */
  readonly programFormat?: 'function-body' | 'repl' | 'script' | 'scoped-repl';
  /** 是否按所有者保留环境 */
  readonly retainsState?: boolean;
  /** 补全默认值并校验请求 */
  resolve(request: Record<string, unknown>): Record<string, unknown>;
  /** 执行已解析程序 */
  run(spec: Record<string, unknown>): Promise<PtcResultLike>;
  /** 释放某个会话的保留环境 */
  release?(owner: object): Promise<void>;
}

/** 允许无损传递到程序内的 JSON 值 */
type PtcJsonValue =
  | null
  | boolean
  | number
  | string
  | PtcJsonValue[]
  | { [key: string]: PtcJsonValue };

/** 透传的工具函数签名 */
type PtcBindingFunction = (args: unknown, signal?: AbortSignal) => Promise<PtcJsonValue>;

/** 单线程程序执行串行链 */
const threadChains = new Map<string, Promise<void>>();

/** 会话级 PTC 状态所有者（用于运行时回收保留环境） */
const threadOwners = new Map<string, object>();

/**
 * 解析根上下文中的官方 PTC 运行时
 *
 * @returns 运行时实例；不可用时 undefined
 */
function resolvePtcRuntime(): PtcRuntimeLike | undefined {
  try {
    const root = readPtcRoot();
    const runtime = root?.get?.('ptcRuntime');
    const candidate = runtime as Partial<PtcRuntimeLike> | undefined;
    if (
      candidate &&
      typeof candidate.resolve === 'function' &&
      typeof candidate.run === 'function'
    ) {
      return candidate as PtcRuntimeLike;
    }
  } catch {
    // info 插件运行时未启动时按不可用处理
  }
  return undefined;
}

/** 读取 Cordis 根上下文（未启动或异常时 undefined） */
function readPtcRoot(): { get?: (name: string) => unknown } | undefined {
  try {
    return getRootCtx() as unknown as { get?: (name: string) => unknown } | undefined;
  } catch {
    return undefined;
  }
}

/**
 * 复制为普通 JSON 值（移除函数/undefined 与循环引用）
 *
 * @param value 原始值
 * @param seen 当前递归路径集合
 * @returns 无损 JSON 值；无法表示时 undefined
 */
function toJsonValue(value: unknown, seen: WeakSet<object> = new WeakSet()): PtcJsonValue | undefined {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== 'object') {
    return undefined;
  }
  if (seen.has(value)) {
    return undefined;
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => toJsonValue(item, seen) ?? null);
    }
    const result: Record<string, PtcJsonValue> = {};
    for (const [key, item] of Object.entries(value)) {
      const cloned = toJsonValue(item, seen);
      if (cloned !== undefined) {
        result[key] = cloned;
      }
    }
    return result;
  } finally {
    seen.delete(value);
  }
}

/**
 * 归一化单个 PTC 工具返回值为模型可比较的无损 JSON 值
 *
 * @param value 原始工具返回值
 * @returns 无损 JSON 值
 */
export function normalizePtcToolResult(value: unknown): PtcJsonValue {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (record.type === 'content' && Array.isArray(record.value)) {
      const text = record.value
        .map((block) => {
          if (!block || typeof block !== 'object') {
            return '';
          }
          const item = block as Record<string, unknown>;
          if (item.type === 'text' && typeof item.text === 'string') {
            return item.text;
          }
          if (item.type === 'media' || item.type === 'image') {
            return '[image result omitted in PTC text]';
          }
          return '';
        })
        .filter(Boolean)
        .join('\n');
      return text;
    }
  }
  if (typeof value === 'string') {
    return value;
  }
  return toJsonValue(value) ?? (value === undefined ? null : String(value));
}

/**
 * 把任意 JSON Schema 裁剪为 PTC SDK 生成器支持的类型子集
 *
 * @param raw 原始 schema 节点
 * @returns 精简后的 JSON Schema 节点
 */
export function normalizePtcJsonSchema(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { type: 'object', properties: {} };
  }
  const node = raw as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const key of ['title', 'description', 'default', 'examples'] as const) {
    if (Object.hasOwn(node, key)) {
      const cloned = toJsonValue(node[key]);
      if (cloned !== undefined) {
        result[key] = cloned;
      }
    }
  }
  const rawType = node.type;
  if (Array.isArray(rawType)) {
    const branches = rawType
      .filter((item): item is string => typeof item === 'string')
      .map((item) => normalizePtcJsonSchema({ ...node, type: item }));
    if (branches.length > 0) {
      result.anyOf = branches;
      return result;
    }
  }
  const oneOf = Array.isArray(node.anyOf) ? node.anyOf : Array.isArray(node.oneOf) ? node.oneOf : undefined;
  if (oneOf && oneOf.length > 0) {
    result.anyOf = oneOf.map((branch) => normalizePtcJsonSchema(branch));
    return result;
  }
  const type = typeof rawType === 'string'
    ? rawType
    : Object.hasOwn(node, 'properties') || Object.hasOwn(node, 'required')
      ? 'object'
      : Object.hasOwn(node, 'items')
        ? 'array'
        : undefined;
  if (!type) {
    return result;
  }
  result.type = type;
  if (type === 'object') {
    const rawProperties = node.properties && typeof node.properties === 'object' && !Array.isArray(node.properties)
      ? (node.properties as Record<string, unknown>)
      : {};
    const properties: Record<string, unknown> = {};
    for (const [name, schema] of Object.entries(rawProperties)) {
      properties[name] = normalizePtcJsonSchema(schema);
    }
    result.properties = properties;
    if (Array.isArray(node.required)) {
      const required = node.required.filter((item): item is string =>
        typeof item === 'string' && Object.hasOwn(properties, item),
      );
      if (required.length > 0) {
        result.required = required;
      }
    }
  } else if (type === 'array') {
    if (Object.hasOwn(node, 'items')) {
      result.items = normalizePtcJsonSchema(node.items);
    }
  } else if (['string', 'number', 'integer', 'boolean', 'null'].includes(type)) {
    if (Array.isArray(node.enum)) {
      const values = node.enum.map((item) => toJsonValue(item)).filter((item) => item !== undefined);
      if (values.length > 0) {
        result.enum = values;
      }
    }
    if (Object.hasOwn(node, 'const')) {
      const constant = toJsonValue(node.const);
      if (constant !== undefined) {
        result.const = constant;
      }
    }
  }
  return result;
}

/** 从 AI SDK 工具提取 PTC SDK 声明 */
function toSdkSchema(name: string, rawTool: unknown): ToolSdkSchema {
  const toolRecord = rawTool && typeof rawTool === 'object'
    ? (rawTool as Record<string, unknown>)
    : {};
  let parameters: Record<string, unknown> = { type: 'object', properties: {} };
  try {
    const inputSchema = toolRecord.inputSchema;
    if (inputSchema !== undefined) {
      const schema = asSchema(inputSchema as Parameters<typeof asSchema>[0]);
      parameters = normalizePtcJsonSchema(schema.jsonSchema);
    }
  } catch {
    // info schema 转换失败时保留空对象参数
  }
  return {
    name,
    description: typeof toolRecord.description === 'string' ? toolRecord.description : '',
    parameters,
    output: { type: 'string' },
  };
}

/**
 * 生成 PTC 系统提示词段（仅入口限制 + 官方 SDK/用法说明）
 *
 * @param tools 本轮最终工具集
 * @param programFormat 运行时程序格式
 * @returns 注入系统提示词的段落；无工具时为空串
 */
export function buildPtcSdkSection(
  tools: ToolSet,
  programFormat: ToolRuntimeFormat = 'scoped-repl',
): string {
  const names = Object.keys(tools as Record<string, unknown>).sort();
  if (names.length === 0) {
    return '';
  }
  const schemas = names.map((name) => toSdkSchema(name, (tools as Record<string, unknown>)[name]));
  return [
    '## Programming tools with run_code',
    PTC_ONLY_INSTRUCTION,
    renderToolsSdk(schemas, programFormat),
  ].join('\n\n');
}

/** PTC 运行时程序格式 */
type ToolRuntimeFormat = 'function-body' | 'repl' | 'script' | 'scoped-repl';

/**
 * 取会话级状态所有者（同一会话跨调用保留同一所有者和运行环境）
 *
 * @param threadId 会话 id
 * @returns 稳定对象引用
 */
function ownerForThread(threadId: string): object {
  let owner = threadOwners.get(threadId);
  if (!owner) {
    owner = {};
    threadOwners.set(threadId, owner);
  }
  return owner;
}

/**
 * 释放某个会话的 PTC 保留环境（线程删除时调用）
 *
 * @param threadId 会话 id
 */
export async function releasePtcThreadState(threadId: string): Promise<void> {
  const owner = threadOwners.get(threadId);
  if (!owner) {
    return;
  }
  threadOwners.delete(threadId);
  const runtime = resolvePtcRuntime();
  if (runtime?.release) {
    await runtime.release(owner).catch(() => undefined);
  }
}

/** 单次程序执行参数 */
interface PtcProgramExecution {
  /** 本轮最终工具集 */
  tools: ToolSet;
  /** 会话 id */
  threadId: string;
  /** 工作区根 */
  workspaceRoot?: string;
  /** 编程入口参数 */
  input: { code: string; description: string; timeoutMs?: number };
  /** 外层工具调用 id */
  callId: string;
  /** 外层取消信号 */
  signal?: AbortSignal;
  /** 可注入运行时（测试用；undefined 取根上下文） */
  runtime?: PtcRuntimeLike | null;
  /** 每分钟调用额度（测试或后续配置用；缺省为内置默认值） */
  maxSubCallsPerMinute?: number;
}

/**
 * 执行一次 run_code 程序并返回模型可读结果
 *
 * @param options 执行参数
 * @returns 文本结果或带分类的错误文本
 */
export async function executePtcProgram(options: PtcProgramExecution): Promise<string> {
  const runtime = options.runtime === undefined ? resolvePtcRuntime() : options.runtime ?? undefined;
  if (!runtime) {
    return 'Error: PTC runtime is unavailable. Enable the desktop runtime and retry.';
  }
  const toolRecord = options.tools as Record<string, unknown>;
  const names = Object.keys(toolRecord).filter((name) => name !== PTC_RUN_CODE_TOOL_NAME).sort();
  // info 本次程序的调用额度参数（进入 runtime 前先归一，错误文本与实际判定共用）
  const perMinute = normalizePtcCallsPerMinute(options.maxSubCallsPerMinute);
  // info 内部取消控制器：预算终止只影响当前程序，不向外部信号扩散
  const runController = new AbortController();
  const outerSignal = options.signal;
  const abortRun = (reason: unknown): void => {
    if (!runController.signal.aborted) runController.abort(reason);
  };
  const onOuterAbort = (): void => abortRun(outerSignal?.reason);
  if (outerSignal?.aborted) {
    onOuterAbort();
  } else {
    outerSignal?.addEventListener('abort', onOuterAbort, { once: true });
  }
  // info 工具调用尝试序号（所有绑定共享；排队、参数错误、执行失败都计数）
  let callSequence = 0;
  // info 本次程序解析后的超时与总尝试额度；运行前由 resolve 结果写入
  let resolvedTimeoutMs: number | null | undefined;
  let callAllowance = Number.POSITIVE_INFINITY;
  // info 预算耗尽错误；一旦置位则最终结果优先按预算错误返回
  let limitError: Error | undefined;
  const functions: Record<string, PtcBindingFunction> = {};
  for (const name of names) {
    const candidate = toolRecord[name];
    const tool = candidate && typeof candidate === 'object'
      ? (candidate as Record<string, unknown>)
      : undefined;
    if (!tool || typeof tool.execute !== 'function') {
      continue;
    }
    const execute = tool.execute as (
      args: unknown,
      callOptions: { toolCallId: string; abortSignal?: AbortSignal; messages: unknown[] },
    ) => Promise<unknown>;
    functions[name] = async (args, signal) => {
      if (runController.signal.aborted) {
        throw new Error(`run_code is over; ${name} not dispatched`);
      }
      callSequence += 1;
      if (callSequence > callAllowance) {
        const error = new Error(formatPtcCallLimitMessage({
          limit: callAllowance,
          attempt: callSequence,
          perMinute,
          timeoutMs: resolvedTimeoutMs,
          toolName: name,
        }));
        limitError ??= error;
        abortRun(error);
        throw error;
      }
      const bindingSignal = signal
        ? AbortSignal.any([signal, runController.signal])
        : runController.signal;
      const value = await execute.call(tool, args ?? {}, {
        toolCallId: `${options.callId}:ptc:${callSequence}`,
        abortSignal: bindingSignal,
        messages: [],
      });
      return normalizePtcToolResult(value);
    };
  }
  const owner = ownerForThread(options.threadId);
  let result: PtcResultLike;
  try {
    const request: Record<string, unknown> = {
      program: options.input.code,
      description: options.input.description,
      discardCompletion: true,
      stateOwner: owner,
      bindings: [{ global: 'tools', functions }],
      cwd: options.workspaceRoot ?? process.cwd(),
      ...(typeof options.input.timeoutMs === 'number' ? { timeoutMs: options.input.timeoutMs } : {}),
      signal: runController.signal,
    };
    const spec = runtime.resolve(request);
    const timeoutValue = spec.timeoutMs;
    resolvedTimeoutMs =
      timeoutValue === null
        ? null
        : typeof timeoutValue === 'number'
          ? timeoutValue
          : undefined;
    callAllowance = resolvePtcCallAllowance(resolvedTimeoutMs, perMinute);
    try {
      result = await runtime.run(spec);
    } catch (error: unknown) {
      if (limitError) return limitError.message;
      throw error;
    }
  } finally {
    outerSignal?.removeEventListener('abort', onOuterAbort);
    if (!runController.signal.aborted) runController.abort();
  }
  const outputText = (result.output ?? [])
    .filter((item) => item.type === 'text' && typeof item.text === 'string')
    .map((item) => item.text ?? '')
    .join('');
  if (limitError) {
    return `${limitError.message}${outputText ? `\nCaptured output:\n${outputText}` : ''}`;
  }
  if (result.error) {
    return `Error: run_code failed (${result.error.kind}): ${result.error.message}${outputText ? `\n${outputText}` : ''}`;
  }
  if (outputText) {
    return outputText;
  }
  return result.value === undefined ? '' : JSON.stringify(result.value);
}

/**
 * 构造 PTC 模式本轮模型工具集（唯一入口 run_code）与系统提示词段
 *
 * @param options 工具集、线程、工作区及可选测试运行时
 * @returns 模型工具集与提示词段
 */
export async function createPtcToolMode(options: {
  /** 本轮最终工具集（已完成只读/权限/无头门控） */
  tools: ToolSet;
  /** 会话 id */
  threadId: string;
  /** 工作区根 */
  workspaceRoot?: string;
  /** 可注入运行时（测试用） */
  runtime?: PtcRuntimeLike | null;
}): Promise<{ toolSet: ToolSet; sdkSection: string }> {
  const runtime = options.runtime === undefined ? resolvePtcRuntime() : options.runtime ?? undefined;
  const sdkSection = buildPtcSdkSection(
    options.tools,
    runtime?.programFormat ?? 'scoped-repl',
  );
  const runCode = aiTool({
    description:
      'Execute a TypeScript program that can call the available tools through the generated SDK. ' +
      'Use inspect(...values) to show results to the model; call all tools through tools.<name>.',
    inputSchema: z.object({
      code: z.string().min(1).describe('TypeScript program source for the PTC runtime'),
      description: z.string().min(1).describe('Short summary of what the program does'),
      timeoutMs: z.number().int().positive().optional().describe('Optional execution timeout in ms'),
    }),
    execute: async (
      input: { code: string; description: string; timeoutMs?: number },
      callOptions: { toolCallId?: string; abortSignal?: AbortSignal },
    ) => {
      const threadId = options.threadId;
      const callId = callOptions.toolCallId ?? `${PTC_RUN_CODE_TOOL_NAME}:${Date.now()}`;
      const previous = threadChains.get(threadId) ?? Promise.resolve();
      const execution = previous
        .catch(() => undefined)
        .then(() =>
          executePtcProgram({
            tools: options.tools,
            threadId,
            ...(options.workspaceRoot ? { workspaceRoot: options.workspaceRoot } : {}),
            input,
            callId,
            ...(callOptions.abortSignal ? { signal: callOptions.abortSignal } : {}),
            ...(options.runtime !== undefined ? { runtime: options.runtime } : {}),
          }),
        );
      const tail = execution.then(() => undefined, () => undefined);
      threadChains.set(threadId, tail);
      try {
        return await execution;
      } finally {
        if (threadChains.get(threadId) === tail) {
          threadChains.delete(threadId);
        }
      }
    },
  });
  return {
    toolSet: { [PTC_RUN_CODE_TOOL_NAME]: runCode } as ToolSet,
    sdkSection,
  };
}
