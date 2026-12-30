/**
 * 工具钩子接线内核：把工作区钩子包装进工具集执行边界。
 *
 * 口径：
 * - 仅包装带 `execute` 的工具，其余属性原样保留；
 * - 首次执行前先过审批门，未批准时钩子整体跳过（工具仍可执行）；
 * - 前置钩子可拒绝或改写入参，后置钩子只追加标注；
 * - 默认 fail-open 时钩子异常不阻断工具，fail-safe 时前置错误/超时阻断并支持熔断降级。
 */

import {
  mergeToolResultPatches,
  runHooks,
  type HookDefinition,
} from '../../core/hookContractCore';
import { HookFailureGate } from '../../core/hookFailureGateCore';
import { selectHooksForTool, type HookConfigEntry, type HooksConfig } from './hooksConfigCore';
import type { HookExecutor } from './hooksRunCore';
import { buildHookDefinitions } from './hooksService';
import {
  buildHookContextScopeKey,
  discardHookContext,
  enqueueHookAdditionalContext,
} from './hookContextCore';
import { createOrderedToolStages } from './toolExecutionOrderCore';
import { readExecuteAbortSignal, toolAbortReason } from '../chat/toolAbortCore';

/** 工具执行函数签名 */
export type ToolExecute = (input: unknown, options?: unknown) => Promise<unknown>;

/** 可包装工具形状 */
export interface WrappableTool {
  /** 执行函数 */
  execute?: ToolExecute;
  /** 其他透传字段 */
  [key: string]: unknown;
}

/** 工具钩子运行态 */
export interface ToolHookRuntime {
  /** 包装工具集 */
  wrap(tools: Record<string, unknown>): Record<string, unknown>;
  /** 执行会话结束钩子 */
  runSessionEnd(): Promise<{ errors: Array<{ name: string; message: string }>; notes: string[] }>;
}

/** 创建运行态入参 */
export interface CreateToolHookRuntimeParams {
  /** 归一化钩子配置 */
  config: HooksConfig;
  /** 工作区根 */
  workspaceRoot: string;
  /** 会话 id */
  sessionId: string;
  /** 子代理 id（缺省为主轮；上下文队列按会话+代理隔离） */
  agentId?: string;
  /** 轮次中止信号 */
  signal?: AbortSignal;
  /** 首次执行审批请求（返回 true 视为批准） */
  ensureApproved: () => Promise<boolean>;
  /** 执行器（测试替换） */
  executor?: HookExecutor;
  /** 时钟注入（测试用） */
  now?: () => number;
  /** 观测日志 */
  log?: (message: string, data?: Record<string, unknown>) => void;
}

/** 单工具钩子集合 */
interface ToolHookSet {
  /** 前置钩子 */
  pre: HookDefinition[];
  /** 后置钩子 */
  post: HookDefinition[];
}

/**
 * 追加后置钩子标注到工具结果
 *
 * @param result 原始工具结果
 * @param notes 标注文本
 * @returns 追加标注后的结果
 */
export function appendHookNotes(result: unknown, notes: readonly string[]): unknown {
  if (notes.length === 0) {
    return result;
  }
  const block = notes.map((note) => `[hook] ${note}`).join('\n');
  if (typeof result === 'string') {
    return `${result}\n\n${block}`;
  }
  if (result && typeof result === 'object' && !Array.isArray(result)) {
    return { ...result, hookNotes: notes };
  }
  return `${String(result)}\n\n${block}`;
}

/**
 * 判定工具结果是否显式失败（仅 isError=true 视为失败）
 *
 * @param result 工具结果
 * @returns 失败 true
 */
function isToolErrorResult(result: unknown): boolean {
  return Boolean(
    result &&
      typeof result === 'object' &&
      (result as { isError?: unknown }).isError === true,
  );
}

/**
 * 应用后置钩子的内容替换：保留原始结果其余字段引用，仅覆盖替换字段。
 *
 * 单补丁语义由共享合并内核统一处理，保留旧入口兼容调用方。
 *
 * @param result 原始工具结果
 * @param replacement 后置钩子替换内容；undefined 表示不替换
 * @returns 替换后的工具结果
 */
export function applyPostHookContent(result: unknown, replacement: unknown): unknown {
  if (replacement === undefined) {
    return result;
  }
  return mergeToolResultPatches(result, { content: replacement });
}

/**
 * 创建工具钩子运行态
 *
 * @param params 配置、工作区、会话与审批调用
 * @returns 运行态；无启用钩子时返回 null
 */
export function createToolHookRuntime(params: CreateToolHookRuntimeParams): ToolHookRuntime | null {
  const activeHooks = params.config.hooks.filter((hook) => hook.enabled);
  if (activeHooks.length === 0) {
    return null;
  }
  const definitionCache = new Map<string, ToolHookSet>();
  /** 本运行态的上下文队列作用域（主子代理隔离） */
  const contextScopeKey = buildHookContextScopeKey({
    threadId: params.sessionId,
    ...(params.agentId ? { agentId: params.agentId } : {}),
  });
  /** 按工具隔离的失败策略执行门（避免单工具钩子崩溃波及其他工具） */
  const failureGates = new Map<string, HookFailureGate>();
  /** 本轮共享的工具阶段顺序队列：前置/审批串行、后置按调用顺序提交 */
  const stages = createOrderedToolStages();

  /** 取指定工具的失败策略执行门（默认 fail-open） */
  const failureGateForTool = (toolName: string): HookFailureGate => {
    const cached = failureGates.get(toolName);
    if (cached) {
      return cached;
    }
    const gate = new HookFailureGate({
      failurePolicy: params.config.failurePolicy,
      failureThreshold: params.config.circuitBreaker.failureThreshold,
      recoveryMs: params.config.circuitBreaker.recoveryMs,
      ...(params.now ? { now: params.now } : {}),
    });
    failureGates.set(toolName, gate);
    return gate;
  };
  let approvalPromise: Promise<boolean> | null = null;

  /** 读取或发起首次审批 */
  const ensureApproved = (): Promise<boolean> => {
    approvalPromise ??= params.ensureApproved().catch((error: unknown) => {
      params.log?.('hooks approval failed', { error: error instanceof Error ? error.message : String(error) });
      return false;
    });
    return approvalPromise;
  };

  /** 取指定工具命中的钩子定义（按工具名缓存） */
  const hooksForTool = (toolName: string): ToolHookSet => {
    const cached = definitionCache.get(toolName);
    if (cached) {
      return cached;
    }
    const entryKey = `${toolName}`;
    const preEntries: HookConfigEntry[] = selectHooksForTool(params.config, 'pre-tool', toolName);
    const postEntries: HookConfigEntry[] = selectHooksForTool(params.config, 'post-tool', toolName);
    const set: ToolHookSet = {
      pre: preEntries.length
        ? buildHookDefinitions({
            entries: preEntries,
            workspaceRoot: params.workspaceRoot,
            sessionId: params.sessionId,
            ...(params.executor ? { executor: params.executor } : {}),
            ...(params.signal ? { signal: params.signal } : {}),
          })
        : [],
      post: postEntries.length
        ? buildHookDefinitions({
            entries: postEntries,
            workspaceRoot: params.workspaceRoot,
            sessionId: params.sessionId,
            ...(params.executor ? { executor: params.executor } : {}),
            ...(params.signal ? { signal: params.signal } : {}),
          })
        : [],
    };
    definitionCache.set(entryKey, set);
    return set;
  };

  /** 包装单个工具 */
  const wrapOne = (toolName: string, tool: WrappableTool): WrappableTool => {
    const original = tool.execute;
    if (typeof original !== 'function') {
      return tool;
    }
    const hookSet = hooksForTool(toolName);
    if (hookSet.pre.length === 0 && hookSet.post.length === 0) {
      return tool;
    }
    /** 本工具的失败策略执行门 */
    const failureGate = failureGateForTool(toolName);
    return {
      ...tool,
      execute: (input: unknown, options?: unknown): Promise<unknown> => {
        /** AI SDK 的取消信号：排队等待准备阶段时也要及时退出 */
        const signal = readExecuteAbortSignal(options);
        if (signal?.aborted) {
          return Promise.reject(toolAbortReason(signal));
        }
        /** 本次执行体结果（区分成功/异常，统一进入后置提交阶段） */
        type BodyOutcome =
          | { readonly ok: true; readonly outcome: unknown }
          | { readonly ok: false; readonly error: unknown };
        return (async (): Promise<unknown> => {
          /** 准备阶段结果；skip=true 表示未获审批、不执行钩子 */
          const prepared = await stages.prepare(async (): Promise<
            | { readonly skip: true }
            | {
                readonly skip: false;
                readonly effectiveInput: unknown;
                readonly preContext: string[];
                readonly gateNotes: string[];
              }
          > => {
            if (signal?.aborted) {
              throw toolAbortReason(signal);
            }
            const approved = await ensureApproved();
            if (signal?.aborted) {
              throw toolAbortReason(signal);
            }
            if (!approved) {
              return { skip: true };
            }
            /** 前置钩子熔断降级的可见提示 */
            const gateNotes: string[] = [];
            /** 实际传给工具的入参（可能被前置钩子替换） */
            let effectiveInput = input;
            /** 前置钩子附加上下文（工具成功时才入队） */
            let preContext: string[] = [];
            if (hookSet.pre.length > 0) {
              const gateInput = failureGate.beforePreTool();
              if (gateInput.skip) {
                // info 熔断冷却窗口内跳过前置钩子，临时放行以避免全阻断
                params.log?.('pre-tool hooks circuit open, temporary allow', {
                  toolName,
                  consecutiveFailures: failureGate.getConsecutiveFailures(),
                });
                if (gateInput.note) {
                  gateNotes.push(gateInput.note);
                }
              } else {
                if (signal?.aborted) {
                  throw toolAbortReason(signal);
                }
                const pre = await runHooks('pre-tool', hookSet.pre, {
                  toolName,
                  input,
                  sessionId: params.sessionId,
                });
                if (pre.errors.length > 0) {
                  params.log?.('pre-tool hook errors', { toolName, errors: pre.errors });
                }
                if (!pre.allowed) {
                  throw new Error(
                    `Hook "${pre.blockedBy ?? 'unknown'}" blocked tool "${toolName}": ${pre.reason ?? 'no reason'}`,
                  );
                }
                const gateOutcome = failureGate.afterPreTool(pre.errors);
                if (gateOutcome.note) {
                  params.log?.('pre-tool hooks circuit opened', {
                    toolName,
                    note: gateOutcome.note,
                  });
                }
                if (gateOutcome.blocked) {
                  // info fail-safe 命中：明确抛错，保留 error/timeout 原因，不吞错
                  throw new Error(
                    `Hook fail-safe blocked tool "${toolName}": ${gateOutcome.reason ?? 'no reason'}`,
                  );
                }
                effectiveInput = pre.input;
                preContext = pre.additionalContext;
              }
            }
            return { skip: false, effectiveInput, preContext, gateNotes };
          });
          if (prepared.skip) {
            if (signal?.aborted) throw toolAbortReason(signal);
            return original(input, options);
          }
          const { effectiveInput, preContext, gateNotes } = prepared;
          if (signal?.aborted) {
            throw toolAbortReason(signal);
          }
          /** 执行体结果：执行体立即启动，后置提交仅排队不阻塞其它执行体 */
          const bodyPromise: Promise<BodyOutcome> = (async (): Promise<BodyOutcome> => {
            try {
              return { ok: true, outcome: await original(effectiveInput, options) };
            } catch (error) {
              return { ok: false, error };
            }
          })();
          return stages.commit(async (): Promise<unknown> => {
            const settled = await bodyPromise;
            if (!settled.ok) {
              // info 工具失败也执行后置钩子：只采集附加上下文，替换内容不得把失败改判为成功
              const failureText =
                settled.error instanceof Error ? settled.error.message : String(settled.error);
              const failurePost = await runHooks('post-tool', hookSet.post, {
                toolName,
                input: effectiveInput,
                result: failureText,
                sessionId: params.sessionId,
              });
              if (failurePost.errors.length > 0) {
                params.log?.('post-tool hook errors', { toolName, errors: failurePost.errors });
              }
              enqueueHookAdditionalContext(contextScopeKey, failurePost.additionalContext);
              throw settled.error;
            }
            const outcome = settled.outcome;
            const post = await runHooks('post-tool', hookSet.post, {
              toolName,
              input: effectiveInput,
              result: outcome,
              sessionId: params.sessionId,
            });
            if (post.errors.length > 0) {
              params.log?.('post-tool hook errors', { toolName, errors: post.errors });
            }
            // info 后置上下文先入队，前置上下文仅在工具成功时入队（失败调用不向下一轮注入前置规则）
            enqueueHookAdditionalContext(contextScopeKey, post.additionalContext);
            if (!isToolErrorResult(outcome)) {
              enqueueHookAdditionalContext(contextScopeKey, preContext);
            }
            // info 后置钩子按 content/details 字段合并；isError 失败态粘滞，不得被改回成功
            const postPatches = post.outcomes
              .filter((entry) => entry.status === 'override')
              .map((entry) => ({
                content: entry.result?.content,
                details: entry.result?.details,
                isError: entry.result?.isError,
              }));
            const finalResult = mergeToolResultPatches(outcome, postPatches);
            // info 熔断降级提示与后置标注一起回传，保证调用方可感知
            return appendHookNotes(finalResult, [...post.notes, ...gateNotes]);
          });
        })();
      },
    };
  };

  return {
    wrap(tools: Record<string, unknown>): Record<string, unknown> {
      const wrapped: Record<string, unknown> = {};
      for (const [name, tool] of Object.entries(tools)) {
        wrapped[name] = tool && typeof tool === 'object'
          ? wrapOne(name, tool as WrappableTool)
          : tool;
      }
      return wrapped;
    },
    async runSessionEnd(): Promise<{ errors: Array<{ name: string; message: string }>; notes: string[] }> {
      const entries = selectHooksForTool(params.config, 'session-end', '');
      if (entries.length === 0) {
        return { errors: [], notes: [] };
      }
      const approved = await ensureApproved();
      if (!approved) {
        return { errors: [], notes: [] };
      }
      const definitions = buildHookDefinitions({
        entries,
        workspaceRoot: params.workspaceRoot,
        sessionId: params.sessionId,
        ...(params.executor ? { executor: params.executor } : {}),
        ...(params.signal ? { signal: params.signal } : {}),
      });
      const result = await runHooks('session-end', definitions, { sessionId: params.sessionId });
      if (result.errors.length > 0) {
        params.log?.('session-end hook errors', { errors: result.errors });
      }
      discardHookContext(params.log, 'session-end', result.additionalContext, {
        sessionId: params.sessionId,
      });
      const notes = result.results
        .map((entry) => entry.result?.note)
        .filter((note): note is string => typeof note === 'string' && note.length > 0);
      return { errors: result.errors, notes };
    },
  };
}
