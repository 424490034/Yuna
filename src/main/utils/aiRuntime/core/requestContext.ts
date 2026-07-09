// info requestContext — 每请求上下文注入
// info 基于 AsyncLocalStorage 实现，工具执行期间可通过 getRequestContext() 读取
// info 避免改 createToolAdapter 签名破坏所有调用方

import { AsyncLocalStorage } from 'node:async_hooks';

// info 请求上下文类型 — 与 AiRuntimeStreamParams.requestContext 同构
export type RequestExecutionContext = Record<string, unknown>;

// info AsyncLocalStorage 实例 — 在 streamChat 期间承载 requestContext
const requestContextStorage = new AsyncLocalStorage<RequestExecutionContext>();

// info 在 requestContext 上下文中执行 fn — streamChat 入口调用
// info fn 内的所有同步/异步代码（包括工具 execute）均可通过 getRequestContext() 读取
export function runWithRequestContext<T>(
  context: RequestExecutionContext | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  // info 无 context 时直接执行，零开销
  if (!context || Object.keys(context).length === 0) {
    return fn();
  }
  return requestContextStorage.run(context, fn);
}

// info 获取当前请求上下文 — 工具 execute 内调用
// info 返回 undefined 表示不在 streamChat 上下文中
export function getRequestContext(): RequestExecutionContext | undefined {
  return requestContextStorage.getStore();
}

// info 从请求上下文中读取指定键的值
// info 工具按需读取自己关心的字段，避免直接依赖完整结构
export function getRequestContextValue<T = unknown>(key: string): T | undefined {
  const ctx = requestContextStorage.getStore();
  if (!ctx) return undefined;
  return ctx[key] as T | undefined;
}
