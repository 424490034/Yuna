import { ToolSet, tool as aiTool } from 'ai';
import type { AnyAgentTool } from '../../ai/tools/_shared/toolTypes';
import { resolveToolInputSchema } from '../../ai/tools/_shared/schemaResolver';
import { aiLogger } from '../../logger';
import type { AiRuntimeProviderCompatContext } from '../compat/providerCompatTypes';
import type { ToolPolicySnapshot } from './tools/ToolPolicySnapshot';
import { hasSessionApproval } from './tools/approvalSessionMemory';
import { getRequestContext } from './requestContext';

// info 工具注册表，存储已注册的 AnyAgentTool 实例
const toolRegistry = new Map<string, AnyAgentTool>();

// info 全局策略快照引用（由 tools/index.ts 初始化时注入）
let globalPolicySnapshot: ToolPolicySnapshot | null = null;

// info 注入全局策略快照（由 getToolRegistry 初始化时调用）
export function setGlobalPolicySnapshot(snapshot: ToolPolicySnapshot): void {
  globalPolicySnapshot = snapshot;
}

// info 获取全局策略快照
export function getGlobalPolicySnapshot(): ToolPolicySnapshot | null {
  return globalPolicySnapshot;
}

// info 会话级已审批工具缓存（conversationId → Set<toolName>）
// info 用户审批一次后，会话内同工具自动放行
// info 防止 continueConversation 触发的下一轮模型重新调用同工具时再次卡审批
// info forceApproval 工具（如 askUserQuestion）不走此缓存，每次都询问
const approvedToolsByConversation = new Map<string, Set<string>>();

// info 工具执行超时（60 秒），防止工具无限挂起
const TOOL_EXECUTION_TIMEOUT_MS = 60_000;

// info 标记工具在指定会话内已获审批 — IPC 审批响应路径调用
// info 标记后，同会话内的非 forceApproval 工具后续 needsApproval 直接返回 false（自动执行）
export function markToolApproved(
  conversationId: string,
  toolName: string,
): void {
  if (!conversationId || !toolName) {
    aiLogger.warn(
      `[ToolAdapter] markToolApproved 参数为空: conversationId=${conversationId || '(空)'}, tool=${toolName || '(空)'}`,
    );
    return;
  }
  let set = approvedToolsByConversation.get(conversationId);
  if (!set) {
    set = new Set<string>();
    approvedToolsByConversation.set(conversationId, set);
  }
  if (!set.has(toolName)) {
    set.add(toolName);
    aiLogger.info(
      `[ToolAdapter] 标记工具已审批: conversationId=${conversationId}, tool=${toolName}, 已审批数=${set.size}`,
    );
  }
}

// info 查询工具在指定会话内是否已审批
function isToolApproved(conversationId: string, toolName: string): boolean {
  const set = approvedToolsByConversation.get(conversationId);
  return set?.has(toolName) ?? false;
}

// info 清空指定会话的审批缓存（会话结束时调用，防止内存泄漏）
export function clearApprovedTools(conversationId: string): void {
  approvedToolsByConversation.delete(conversationId);
}

// info 清空全部会话的审批缓存（全部会话清理时调用，防止内存泄漏）
export function clearAllApprovedTools(): void {
  approvedToolsByConversation.clear();
}

// info 从 requestContext 中读取 conversationId（由 streamChat 调用方注入）
function getConversationIdFromContext(): string {
  const ctx = getRequestContext();
  if (!ctx) return '';
  const v = ctx.conversationId;
  return typeof v === 'string' ? v : '';
}

// info 审批回调所需的最小工具定义（createNeedsApproval 的入参契约）
// info 仅需 name + 可选 needsApprovalInput/forceApproval，AnyAgentTool 天然满足该结构
// info 供 AiRuntimeCore 对未注入审批的 legacy 内置工具复用完整审批判定
export interface NeedsApprovalToolDef {
  name: string;
  needsApprovalInput?: AnyAgentTool['needsApprovalInput'];
  forceApproval?: boolean;
  // info 只读观察类工具标志：permissionMode=explore 时免审批放行
  readOnly?: boolean;
}

// info 创建 needsApproval 回调 — F36 统一审批入口
// info 严禁返回永不 resolve 的 Promise —— AI SDK 内部 await 此 Promise 会阻塞整个 ToolLoopAgent（旧版 bug 根因）
// info 审批等待由 handleStreamCompletion + consumeStream + registerApprovalWaiter 协同实现
// info conversationId 来源：createToolAdapter 调用方通过闭包注入（主路径，避免 streamText 惰性消费时 AsyncLocalStorage 上下文丢失）
// info 后备：AsyncLocalStorage requestContext（用于未注入 conversationId 的旧调用方）
// info permissionMode 三档免审批（refactor-edge-agent-shared-base 下沉共享层）：
// info auto 全放行（forceApproval/needsApprovalInput 除外）/ explore 仅 readOnly 放行 / ask 未设置行为不变
export function createNeedsApproval(
  toolDef: NeedsApprovalToolDef,
  conversationIdFromAdapter?: string,
  _contextWindow?: number,
  permissionMode?: 'auto' | 'explore' | 'ask',
) {
  const toolName = toolDef.name;

  return async (input: unknown, _context: unknown): Promise<boolean> => {
    // info permissionMode 三档免审批：auto/explore 分支最前置（优先级最高）
    // info auto：全放行，但 forceApproval（askUserQuestion 等）与 needsApprovalInput
    // info（按入参条件判定）不被覆盖，保持强审批语义
    if (
      permissionMode === 'auto' &&
      !toolDef.forceApproval &&
      !toolDef.needsApprovalInput
    ) {
      return false;
    }
    // info explore：仅 readOnly 观察类工具放行，写操作维持原判定
    if (permissionMode === 'explore' && toolDef.readOnly) {
      return false;
    }

    // info F37 Edge 重构：宏工具等支持按入参条件判定审批（needsApprovalInput）
    // info 优先于 forceApproval，按 action 类型决定（只读放行、危险审批），不走会话缓存
    if (toolDef.needsApprovalInput) {
      try {
        const needApproval = toolDef.needsApprovalInput(
          input as Record<string, unknown>,
        );
        if (needApproval) {
          // info 危险动作需审批：先查会话缓存（用户审批过同类可放行），无则需审批
          // info 会话缓存命中两形态：整工具放行（markToolApproved）/ 工具+参数模式（approve-for-session）
          const conversationId =
            conversationIdFromAdapter ?? getConversationIdFromContext();
          if (
            conversationId &&
            (isToolApproved(conversationId, toolName) ||
              hasSessionApproval(conversationId, toolName, input))
          ) {
            aiLogger.info(
              `[ToolAdapter] 命中会话审批缓存，自动放行: conversationId=${conversationId}, tool=${toolName}`,
            );
            return false;
          }
          return true;
        }
        // info 只读动作 → 无需审批
        return false;
      } catch (err) {
        aiLogger.warn(
          `[ToolAdapter] needsApprovalInput 判定异常，保守审批: tool=${toolName}, err=${err instanceof Error ? err.message : String(err)}`,
        );
        return true;
      }
    }

    // info forceApproval 工具（askUserQuestion 等）始终需要审批，不走缓存
    if (toolDef.forceApproval) {
      return true;
    }

    // info approve-for-session 会话记忆命中 → 自动放行
    // info 会话记忆仅在用户显式会话范围决策后产生，优先级高于 fail-closed 默认
    const conversationIdForSession =
      conversationIdFromAdapter ?? getConversationIdFromContext();
    if (
      conversationIdForSession &&
      hasSessionApproval(conversationIdForSession, toolName, input)
    ) {
      aiLogger.info(
        `[ToolAdapter] 命中会话范围审批记忆，自动放行: conversationId=${conversationIdForSession}, tool=${toolName}`,
      );
      return false;
    }

    // info 无策略快照 → fail-closed，默认需审批
    if (!globalPolicySnapshot) {
      return true;
    }

    // info 会话级已审批缓存命中 → 自动放行（SDK 执行工具）
    // info conversationId 优先使用闭包注入值（来自 createToolAdapter 调用方），后备走 AsyncLocalStorage
    const conversationId =
      conversationIdFromAdapter ?? getConversationIdFromContext();
    if (conversationId && isToolApproved(conversationId, toolName)) {
      aiLogger.info(
        `[ToolAdapter] 命中会话审批缓存，自动放行: conversationId=${conversationId}, tool=${toolName}`,
      );
      return false;
    }

    const access = globalPolicySnapshot.resolve(
      toolName,
      input as Record<string, unknown> | undefined,
    );

    // info 策略判定为 auto → 无需审批
    if (access.approval === 'auto') {
      return false;
    }

    // info 需要审批 → 立即返回 true，SDK 会 emit tool-approval-request 并结束本步
    return true;
  };
}

// info 将单个 AnyAgentTool 转换为 Vercel AI SDK 的 Tool 格式
// info F36: 注入 needsApproval 回调，统一委托至 ToolPolicySnapshot
// info conversationId 通过闭包注入 needsApproval，避免 streamText 惰性消费时 AsyncLocalStorage 上下文丢失
// info D5: 透传 outputSchema / strict / toModelOutput（可选，不传时行为不变）
function convertToAiTool(
  toolDef: AnyAgentTool,
  conversationId?: string,
  permissionMode?: 'auto' | 'explore' | 'ask',
) {
  // info 统一用 resolveToolInputSchema 处理 parameters → AI SDK Schema 包装对象
  // info 确保所有形态（Zod/AI SDK Schema 包装/纯 JSON Schema）都转为带 schemaSymbol 的包装对象
  // info 避免 AI SDK 内部 asSchema() 在某些上下文下无法识别 Zod 的 ~standard getter，走到 schema() 分支抛 "schema is not a function"
  const inputSchema = resolveToolInputSchema(toolDef.parameters);

  // info D5: 解析 outputSchema（可选）— 复用 resolveToolInputSchema 处理 Zod/JSON Schema 多形态
  // info 不提供时 aiTool 不设 outputSchema，execute 返回值无结构约束
  const resolvedOutputSchema = toolDef.outputSchema
    ? resolveToolInputSchema(toolDef.outputSchema)
    : undefined;

  // info D5: 内联构造 aiTool 参数 + 条件 spread 可选字段
  // info aiTool 重载要求 Tool<never, never>，Schema<unknown> 协变不兼容，用类型断言处理
  // info 用内联对象字面量让 aiTool 重载能正确推断（先构造中间变量会丢失重载推断）
  return aiTool({
    description: toolDef.description,
    inputSchema: inputSchema as unknown as Parameters<
      typeof aiTool
    >[0]['inputSchema'],
    // info D5: 透传 outputSchema（可选）— 让 provider 做 constrained decoding
    ...(resolvedOutputSchema
      ? {
          outputSchema: resolvedOutputSchema as unknown as NonNullable<
            Parameters<typeof aiTool>[0]['outputSchema']
          >,
        }
      : {}),
    // info D5: 透传 strict（可选）— 启用 provider 级强约束输出
    ...(toolDef.strict !== undefined ? { strict: toolDef.strict } : {}),
    // info D5: 透传 toModelOutput（可选）— 把 execute 返回值转为模型可见内容
    ...(toolDef.toModelOutput
      ? {
          toModelOutput: toolDef.toModelOutput as unknown as NonNullable<
            Parameters<typeof aiTool>[0]['toModelOutput']
          >,
        }
      : {}),
    // info 统一审批回调 — 委托 ToolPolicySnapshot 判定（auto 放行 / 其余弹审批）
    // info permissionMode 三档：透传到 createNeedsApproval 前置分支
    needsApproval: createNeedsApproval(
      toolDef,
      conversationId,
      undefined,
      permissionMode,
    ),
    execute: async (
      input: Record<string, unknown>,
      sdkOptions?: {
        toolCallId?: string;
        messages?: unknown[];
        abortSignal?: AbortSignal;
      },
    ) => {
      // info N17: 从 AsyncLocalStorage 读取每请求上下文，注入到 ToolExecutionContext.metadata
      // info 工具 execute 期间可通过 context.metadata.requestContext 读取
      const requestContext = getRequestContext();
      const sdkToolCallId = sdkOptions?.toolCallId ?? '';
      const sdkAbortSignal = sdkOptions?.abortSignal;
      // info 构造执行 Promise（优先 executeWithContext，回退 execute）
      const executePromise = toolDef.executeWithContext
        ? toolDef.executeWithContext(input, {
            toolCallId: sdkToolCallId,
            signal: sdkAbortSignal,
            runId: '',
            sessionKey: '',
            timestamp: Date.now(),
            metadata: requestContext ? { requestContext } : undefined,
          })
        : toolDef.execute(input);

      // info 工具执行超时保护：默认 60s，防止工具无限挂起
      // info B-P2-5: 将 timer 句柄移出 Promise 构造，race 结束后显式 clearTimeout，
      // info 避免高频工具调用累积大量到期后才触发的残留定时器
      const timeoutMs = TOOL_EXECUTION_TIMEOUT_MS;
      let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutTimer = setTimeout(() => {
          reject(
            new Error(`工具 "${toolDef.name}" 执行超时 (${timeoutMs / 1000}s)`),
          );
        }, timeoutMs);
        // info N10: unref 防止定时器阻止进程退出
        (timeoutTimer as { unref?: () => void }).unref?.();
      });

      // info 若 SDK 提供了 abortSignal，将其作为第三个 racer — 用户取消时立即中断工具
      const racers: Promise<unknown>[] = [executePromise, timeoutPromise];
      if (sdkAbortSignal) {
        racers.push(
          new Promise<never>((_, reject) => {
            if (sdkAbortSignal.aborted) {
              reject(new Error(`工具 "${toolDef.name}" 被用户取消`));
              return;
            }
            sdkAbortSignal.addEventListener(
              'abort',
              () => reject(new Error(`工具 "${toolDef.name}" 被用户取消`)),
              { once: true },
            );
          }),
        );
      }

      try {
        return (await Promise.race(racers)) as unknown;
      } finally {
        // info B-P2-5: 无论谁胜出都清理超时定时器（超时胜出时清空已触发的 timer 为 no-op）
        if (timeoutTimer) {
          clearTimeout(timeoutTimer);
        }
      }
    },
  });
}

// info 将 AnyAgentTool 数组转换为 Vercel AI SDK 的 ToolSet 格式
// info 不再做 provider 级 schema 归一化，直接把 Zod schema 交给 AI SDK
// info AI SDK 内部会通过 asSchema() 识别 Zod 的 ~standard 属性，并按 provider 做适配
// info compatContext 参数保留用于兼容现有调用方签名，但不再触发 normalizer
// info permissionMode 三档免审批（refactor-edge-agent-shared-base）：auto/explore/ask，未设置行为不变
export function createToolAdapter(
  tools: AnyAgentTool[],
  _compatContext?: AiRuntimeProviderCompatContext,
  _contextWindow?: number,
  conversationId?: string,
  permissionMode?: 'auto' | 'explore' | 'ask',
): ToolSet {
  // info 使用 Record<string, any> 中转，避免 ai SDK Tool<IN,OUT> 泛型不变性导致类型不兼容
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const result: Record<string, any> = {};

  for (const toolDef of tools) {
    result[toolDef.name] = convertToAiTool(
      toolDef,
      conversationId,
      permissionMode,
    );
  }

  return result as ToolSet;
}

// info 注册单个工具到全局注册表
export function registerTool(tool: AnyAgentTool): void {
  if (toolRegistry.has(tool.name)) {
    throw new Error(`工具 "${tool.name}" 已注册，请先调用 removeTool`);
  }
  toolRegistry.set(tool.name, tool);
}

// info 根据名称获取已注册的工具
export function getTool(name: string): AnyAgentTool | undefined {
  return toolRegistry.get(name);
}

// info 获取所有已注册的工具列表
export function listTools(): AnyAgentTool[] {
  return Array.from(toolRegistry.values());
}

// info 从注册表中移除指定工具
export function removeTool(name: string): boolean {
  return toolRegistry.delete(name);
}

// info 清空所有已注册的工具
export function clearTools(): void {
  toolRegistry.clear();
}

// info 工具执行钩子类型（避免直接依赖 HooksRunner 造成循环引用）
export interface ToolExecutionHooks {
  runOnToolExecutionStart?: (event: {
    callId: string;
    toolName: string;
    input: unknown;
    messages: unknown[];
  }) => Promise<void>;
  runOnToolExecutionEnd?: (event: {
    callId: string;
    toolName: string;
    input: unknown;
    messages: unknown[];
    durationMs: number;
    toolOutput:
      | { type: 'tool-result'; output: unknown }
      | { type: 'tool-error'; error: unknown };
  }) => Promise<void>;
}

// info 为 ToolSet 中每个工具的 execute 包装无头工具门（渠道等无 UI 场景权限门控）
// info 拒绝路径返回 rejectionMessage 字符串作为工具结果（
// info 的 rejectionMessage → 工具结果语义），放行路径调用原 execute，行为不变
export function wrapToolsWithHeadlessGate(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tools: Record<string, any>,
  gate: (
    toolName: string,
    input: unknown,
  ) =>
    | { proceed: true }
    | { proceed: false; rejectionMessage: string }
    | Promise<{ proceed: true } | { proceed: false; rejectionMessage: string }>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Record<string, any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wrapped: Record<string, any> = {};
  for (const [name, tool] of Object.entries(tools)) {
    const originalExecute = (tool as Record<string, unknown>).execute;
    if (typeof originalExecute !== 'function') {
      wrapped[name] = tool;
      continue;
    }
    wrapped[name] = {
      ...tool,
      execute: async (input: unknown, options: Record<string, unknown>) => {
        const decision = await gate(name, input);
        if (decision && decision.proceed === false) {
          return decision.rejectionMessage;
        }
        const execFn = originalExecute as (...args: unknown[]) => unknown;
        return execFn(input, options);
      },
    };
  }
  return wrapped;
}

// info 为 ToolSet 中每个工具的 execute 包装 onToolExecutionStart / onToolExecutionEnd 钩子
// info  src/main/ai/runtime/aiSdk/loop/internal.ts:wrapToolsWithExecutionHooks
// info 若无钩子注册则直接返回原 ToolSet（零开销），错误在 end 钩子之后重新抛出
// info 调用链：AiRuntimeCore.streamChat → createAgent → buildAgentSettings → 本函数
// info 经 messageBuilder.ts:148 实际接入主流程，工具耗时/失败可通过 hooks 观测
export function wrapToolsWithExecutionHooks(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tools: Record<string, any>,
  hooks: ToolExecutionHooks,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Record<string, any> {
  if (!hooks.runOnToolExecutionStart && !hooks.runOnToolExecutionEnd) {
    return tools;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const wrapped: Record<string, any> = {};
  for (const [name, tool] of Object.entries(tools)) {
    const originalExecute = (tool as Record<string, unknown>).execute;
    if (typeof originalExecute !== 'function') {
      wrapped[name] = tool;
      continue;
    }

    wrapped[name] = {
      ...tool,
      execute: async (input: unknown, options: Record<string, unknown>) => {
        const toolCallId: string = String(options.toolCallId ?? '');
        const messages: unknown[] = Array.isArray(options.messages)
          ? (options.messages as unknown[])
          : [];

        const startEvent = {
          callId: toolCallId,
          toolName: name,
          input,
          messages,
        };

        await hooks.runOnToolExecutionStart?.(startEvent);

        const startTime = performance.now();
        try {
          // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
          const execFn = originalExecute as (...args: unknown[]) => unknown;
          const output = await execFn(input, options);
          const durationMs = performance.now() - startTime;
          await hooks.runOnToolExecutionEnd?.({
            ...startEvent,
            durationMs,
            toolOutput: { type: 'tool-result', output },
          });
          return output;
        } catch (error) {
          const durationMs = performance.now() - startTime;
          await hooks.runOnToolExecutionEnd?.({
            ...startEvent,
            durationMs,
            toolOutput: { type: 'tool-error', error },
          });
          throw error;
        }
      },
    };
  }
  return wrapped;
}
