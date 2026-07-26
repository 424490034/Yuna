// info Compose Hooks
// info  src/main/utils/aiHelper/ai/feature/composeHooks.ts
// info 将多个 Feature 贡献的钩子片段组合为单一钩子对象
// info void 钩子按声明顺序串行执行；onError 任一返回 retry 则整体 retry

import type { AgentLoopHooks, ErrorContext } from './types';

// info 日志记录器（使用 console 作为降级方案）
const logger = {
  warn: (message: string, error?: unknown): void => {
    console.warn(
      `[composeHooks] ${message}`,
      error instanceof Error ? error.message : String(error ?? ''),
    );
  },
};

// info 组合多个钩子片段为单一钩子对象
export function composeHooks(
  parts: ReadonlyArray<Partial<AgentLoopHooks>>,
): AgentLoopHooks {
  if (parts.length === 0) return {};
  if (parts.length === 1) return parts[0];

  return {
    onStart: chainVoid(parts, 'onStart'),
    onStepFinish: chainVoid(parts, 'onStepFinish'),
    onToolExecutionStart: chainVoid(parts, 'onToolExecutionStart'),
    onToolExecutionEnd: chainVoid(parts, 'onToolExecutionEnd'),
    onFinish: chainVoid(parts, 'onFinish'),
    onError: chainOnError(parts),
    prepareStep: chainPrepareStep(parts),
  };
}

// info void 钩子键类型
type VoidHookKey =
  | 'onStart'
  | 'onStepFinish'
  | 'onToolExecutionStart'
  | 'onToolExecutionEnd'
  | 'onFinish';

// info 串行组合 void 钩子
function chainVoid<K extends VoidHookKey>(
  parts: ReadonlyArray<Partial<AgentLoopHooks>>,
  key: K,
): AgentLoopHooks[K] | undefined {
  type Fn = NonNullable<AgentLoopHooks[K]>;
  const fns = parts
    .map((p) => p[key])
    .filter((f): f is Fn => Boolean(f));
  if (fns.length === 0) return undefined;
  if (fns.length === 1) return fns[0];

  const composed = async (...args: Parameters<Fn>): Promise<void> => {
    for (const fn of fns) {
      try {
        await (fn as (...a: Parameters<Fn>) => unknown)(...args);
      } catch (err) {
        logger.warn(`组合 ${key} 钩子抛出异常；继续执行链`, err);
      }
    }
  };

  return composed as AgentLoopHooks[K];
}

// info 组合 onError 钩子 - 任一返回 retry 则整体 retry
function chainOnError(
  parts: ReadonlyArray<Partial<AgentLoopHooks>>,
): AgentLoopHooks['onError'] | undefined {
  const fns = parts
    .map((p) => p.onError)
    .filter((f): f is NonNullable<AgentLoopHooks['onError']> => Boolean(f));
  if (fns.length === 0) return undefined;
  if (fns.length === 1) return fns[0];

  return async (ctx: ErrorContext) => {
    let action: 'retry' | 'abort' = 'abort';
    for (const fn of fns) {
      try {
        const r = await fn(ctx);
        if (r === 'retry') action = 'retry';
      } catch (err) {
        logger.warn('组合 onError 钩子抛出异常；继续执行链', err);
      }
    }

    return action;
  };
}

// info 组合 prepareStep 钩子
// info 仅 messages 在链中前向传递；其他键浅合并后写入最终结果
function chainPrepareStep(
  parts: ReadonlyArray<Partial<AgentLoopHooks>>,
): AgentLoopHooks['prepareStep'] | undefined {
  const fns = parts
    .map((p) => p.prepareStep)
    .filter((f): f is NonNullable<AgentLoopHooks['prepareStep']> => Boolean(f));
  if (fns.length === 0) return undefined;
  if (fns.length === 1) return fns[0];

  return async (options) => {
    let mutated = options;
    let merged: Record<string, unknown> | undefined;
    for (const fn of fns) {
      const r = await fn(mutated);
      if (r) {
        merged = { ...merged, ...r };
        if (r.messages) {
          mutated = { ...mutated, messages: r.messages };
        }
      }
    }

    return merged as Awaited<
      ReturnType<NonNullable<AgentLoopHooks['prepareStep']>>
    >;
  };
}
