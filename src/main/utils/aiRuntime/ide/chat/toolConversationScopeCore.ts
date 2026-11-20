/**
 * toolConversationScopeCore — 工具会话状态作用域
 *
 * 工具在执行中累积的会话状态（重复读计数、已读版本登记、原生读结果缓存、
 * hashline 快照、冲突登记）按作用域隔离：
 * - 主轮：线程作用域；
 * - 子代理：线程 + 子代理 id；
 * - advisor：线程 + 本次审阅会话 id（每次审阅独立，结束即回收）。
 *
 * 复用的工具实例（advisor 借用主轮工具集）不需重建：执行期环境作用域覆盖
 * 构建期基作用域，工具内状态存取统一读取当前环境作用域。
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import type { ToolSet } from 'ai';

/** 作用域分隔符（线程与代理标识拼接，避免与 id 内字符冲突） */
const SCOPE_SEPARATOR = '\u0001';

/** 无线程标识时的归一化线程名（防组合键漂移） */
const ANONYMOUS_THREAD = '(no-thread)';

/** 作用域身份 */
export interface ToolConversationIdentity {
  /** 线程 id */
  threadId?: string;
  /** 代理标识（子代理任务 id / advisor 会话 id；主轮缺省） */
  agentId?: string;
}

/** 环境作用域存储（工具执行期间生效） */
const ambientScope = new AsyncLocalStorage<string>();

/**
 * 解析作用域键（同一线程下主轮、各子代理、各 advisor 互不相同）
 * @param identity 线程与代理标识
 * @returns 作用域键
 */
export function resolveToolConversationScopeKey(identity: ToolConversationIdentity): string {
  const thread = identity.threadId?.trim() || ANONYMOUS_THREAD;
  const agent = identity.agentId?.trim() ?? '';
  return `${thread}${SCOPE_SEPARATOR}${agent}`;
}

/** 取作用域键所属线程 id */
export function toolConversationScopeThreadId(scopeKey: string): string {
  const index = scopeKey.indexOf(SCOPE_SEPARATOR);
  return index === -1 ? scopeKey : scopeKey.slice(0, index);
}

/** 取作用域键的代理标识（主轮为空串） */
export function toolConversationScopeAgentId(scopeKey: string): string {
  const index = scopeKey.indexOf(SCOPE_SEPARATOR);
  return index === -1 ? '' : scopeKey.slice(index + SCOPE_SEPARATOR.length);
}

/** 判定作用域是否归属指定线程（线程删除联动回收用） */
export function isToolConversationScopeUnderThread(scopeKey: string, threadId: string): boolean {
  const thread = threadId.trim() || ANONYMOUS_THREAD;
  return toolConversationScopeThreadId(scopeKey) === thread;
}

/**
 * 在指定工具会话作用域内执行（工具执行包装入口）
 * @param scopeKey 作用域键
 * @param fn 执行函数
 * @returns 执行结果
 */
export function runInToolConversationScope<T>(scopeKey: string, fn: () => Promise<T>): Promise<T> {
  return ambientScope.run(scopeKey, fn);
}

/** advisor 会话序号（同一毫秒多次审阅仍保持唯一） */
let advisorSessionSeq = 0;

/**
 * 创建 advisor 工具会话标识（线程 + 时间 + 单调序号）
 * @param threadId 所属线程 id
 * @param nowMs 当前时间（测试可注入）
 * @returns advisor 会话 id
 */
export function createAdvisorSessionId(threadId: string, nowMs: number = Date.now()): string {
  advisorSessionSeq = (advisorSessionSeq + 1) % 1_000_000;
  return `advisor:${threadId}:${nowMs.toString(36)}:${advisorSessionSeq.toString(36)}`;
}

/** 当前环境作用域键（未处于工具执行期返回 undefined） */
export function ambientToolConversationScopeKey(): string | undefined {
  return ambientScope.getStore();
}

/**
 * 当前工具状态作用域键
 * @param fallbackThreadId 无环境作用域时回退的线程键（非工具直调场景）
 * @returns 作用域键
 */
export function currentToolStateScopeKey(fallbackThreadId?: string): string {
  const ambient = ambientToolConversationScopeKey();
  if (ambient !== undefined) {
    return ambient;
  }
  return `${(fallbackThreadId ?? '').trim()}${SCOPE_SEPARATOR}`;
}

/** 单工具执行签名（AI SDK 工具 execute 双参形态） */
type ToolExecute = (input: unknown, options: unknown) => unknown;

/**
 * 给单个工具绑定会话作用域
 *
 * 作用域取值规则：
 * - 基作用域带代理标识（子代理/advisor 专属工具集）：强制使用基作用域，
 *   不被父级工具执行链继承下来的环境作用域污染（子代理由 TaskCreate 派发时会继承父作用域）；
 * - 基作用域为主轮（无线程外代理标识）：外层 advisor 作用域优先，使 advisor 复用主轮
 *   工具实例时仍读写自身的会话状态。
 *
 * @param tool 原始工具
 * @param baseScopeKey 构建期基作用域
 * @returns 绑定作用域后的工具
 */
function bindToolConversationScope(tool: unknown, baseScopeKey: string): unknown {
  if (tool === null || typeof tool !== 'object') {
    return tool;
  }
  const record = tool as Record<string, unknown>;
  const execute = record.execute;
  if (typeof execute !== 'function') {
    return tool;
  }
  const original = execute as ToolExecute;
  // info 专属代理工具集固定绑定自身作用域；主轮工具集允许外层 advisor 覆盖
  const forceBaseScope = toolConversationScopeAgentId(baseScopeKey) !== '';
  return {
    ...record,
    execute: async (input: unknown, options: unknown): Promise<unknown> => {
      const scopeKey = forceBaseScope
        ? baseScopeKey
        : (ambientToolConversationScopeKey() ?? baseScopeKey);
      return await runInToolConversationScope(scopeKey, async () => await original(input, options));
    },
  };
}

/**
 * 给整套工具绑定会话作用域（工具集构建末端统一收口）
 * @param tools AI SDK 工具集
 * @param baseScopeKey 构建期基作用域（主轮=线程；子代理=线程+代理 id）
 * @returns 绑定作用域后的工具集
 */
export function bindToolSetConversationScope(tools: ToolSet, baseScopeKey: string): ToolSet {
  const scoped: Record<string, unknown> = {};
  for (const [name, tool] of Object.entries(tools)) {
    scoped[name] = bindToolConversationScope(tool, baseScopeKey);
  }
  return scoped as ToolSet;
}
