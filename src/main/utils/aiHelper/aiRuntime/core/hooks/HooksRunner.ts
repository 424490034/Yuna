// info HooksRunner — 多 AgentLoopHooks 合并 + 顺序执行 + 异常隔离
// info  src/main/ai/runtime/aiSdk/params/composeHooks.ts
// info 将多个 Partial<AgentLoopHooks> 合并为一个调度器，错误隔离（单个失败不影响其他）

import { aiLogger } from '../../../../logger';

import type {
  AgentLoopHooks,
  ErrorContext,
  ToolExecutionStartEvent,
  ToolExecutionEndEvent,
} from '../../../ai/feature/types';

// info 日志前缀 — electron-log 不支持 withContext，使用直接调用
const LOG_PREFIX = '[HooksRunner]';

// info void 类型钩子的键名
type VoidHookKey =
  | 'onStart'
  | 'onStepFinish'
  | 'onToolExecutionStart'
  | 'onToolExecutionEnd'
  | 'onFinish';

// info HooksRunner 类
// info 构造时传入多个 Partial<AgentLoopHooks>，内部合并为单一调度逻辑
// info 每个钩子独立 try-catch，失败不传播
export class HooksRunner {
  // info 合并后的单一 hooks 对象
  private merged: AgentLoopHooks;

  constructor(hookParts: ReadonlyArray<Partial<AgentLoopHooks>>) {
    this.merged = this.compose(hookParts);
  }

  // info 执行 onStart 链 — 依次调用所有非空 onStart，错误隔离
  async runOnStart(): Promise<void> {
    if (this.merged.onStart) {
      try {
        await this.merged.onStart();
      } catch (err) {
        aiLogger.warn(
          `${LOG_PREFIX} onStart hook threw; continuing`,
          err as Error,
        );
      }
    }
  }

  // info 获取合并后的 prepareStep — 返回第一个非空，或 undefined
  getPrepareStep(): AgentLoopHooks['prepareStep'] {
    return this.merged.prepareStep;
  }

  // info 执行 onStepFinish 链
  async runOnStepFinish(
    step: Parameters<NonNullable<AgentLoopHooks['onStepFinish']>>[0],
  ): Promise<void> {
    if (this.merged.onStepFinish) {
      try {
        await this.merged.onStepFinish(step);
      } catch (err) {
        aiLogger.warn(
          `${LOG_PREFIX} onStepFinish hook threw; continuing`,
          err as Error,
        );
      }
    }
  }

  // info 执行 onToolExecutionStart 链
  async runOnToolExecutionStart(event: ToolExecutionStartEvent): Promise<void> {
    if (this.merged.onToolExecutionStart) {
      try {
        await this.merged.onToolExecutionStart(event);
      } catch (err) {
        aiLogger.warn(
          `${LOG_PREFIX} onToolExecutionStart hook threw; continuing`,
          err as Error,
        );
      }
    }
  }

  // info 执行 onToolExecutionEnd 链
  async runOnToolExecutionEnd(event: ToolExecutionEndEvent): Promise<void> {
    if (this.merged.onToolExecutionEnd) {
      try {
        await this.merged.onToolExecutionEnd(event);
      } catch (err) {
        aiLogger.warn(
          `${LOG_PREFIX} onToolExecutionEnd hook threw; continuing`,
          err as Error,
        );
      }
    }
  }

  // info 执行 onFinish 链
  async runOnFinish(): Promise<void> {
    if (this.merged.onFinish) {
      try {
        await this.merged.onFinish();
      } catch (err) {
        aiLogger.warn(
          `${LOG_PREFIX} onFinish hook threw; continuing`,
          err as Error,
        );
      }
    }
  }

  // info 执行 onError 链 — 任一返回 'retry' 则 retry
  // info 所有处理器都会被调用（错误隔离），返回最宽松的决定
  async runOnError(ctx: ErrorContext): Promise<'retry' | 'abort'> {
    if (this.merged.onError) {
      try {
        return await this.merged.onError(ctx);
      } catch (err) {
        aiLogger.warn(
          `${LOG_PREFIX} onError hook threw; defaulting to abort`,
          err as Error,
        );
        return 'abort';
      }
    }
    return 'abort';
  }

  // ──────────────── private ────────────────

  // info 合并多个 Partial<AgentLoopHooks> 为单一 AgentLoopHooks
  // info 逻辑 composeHooks
  private compose(
    parts: ReadonlyArray<Partial<AgentLoopHooks>>,
  ): AgentLoopHooks {
    if (parts.length === 0) return {};
    if (parts.length === 1) return parts[0] as AgentLoopHooks;

    return {
      onStart: this.chainVoid(parts, 'onStart'),
      onStepFinish: this.chainVoid(parts, 'onStepFinish'),
      onToolExecutionStart: this.chainVoid(parts, 'onToolExecutionStart'),
      onToolExecutionEnd: this.chainVoid(parts, 'onToolExecutionEnd'),
      onFinish: this.chainVoid(parts, 'onFinish'),
      onError: this.chainOnError(parts),
      prepareStep: this.chainPrepareStep(parts),
    };
  }

  // info 串联 void 类型钩子 — 提取所有非空函数，合并为顺序调用链
  private chainVoid<K extends VoidHookKey>(
    parts: ReadonlyArray<Partial<AgentLoopHooks>>,
    key: K,
  ): AgentLoopHooks[K] | undefined {
    type Fn = NonNullable<AgentLoopHooks[K]>;
    const fns = parts.map((p) => p[key]).filter((f): f is Fn => Boolean(f));
    if (fns.length === 0) return undefined;
    if (fns.length === 1) return fns[0];

    const composed = async (...args: Parameters<Fn>): Promise<void> => {
      for (const fn of fns) {
        try {
          await (fn as (...a: Parameters<Fn>) => unknown)(...args);
        } catch (err) {
          aiLogger.warn(
            `${LOG_PREFIX} composed ${key} hook threw; continuing chain`,
            err as Error,
          );
        }
      }
    };
    return composed as AgentLoopHooks[K];
  }

  // info 串联 onError 钩子 — 所有处理器都会被调用，任一 'retry' 则 retry
  private chainOnError(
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
          aiLogger.warn(
            `${LOG_PREFIX} composed onError hook threw; continuing chain`,
            err as Error,
          );
        }
      }
      return action;
    };
  }

  // info 串联 prepareStep 钩子
  // info messages 在线程间传递，其余字段 shallow-merge（last-wins）
  private chainPrepareStep(
    parts: ReadonlyArray<Partial<AgentLoopHooks>>,
  ): AgentLoopHooks['prepareStep'] | undefined {
    const fns = parts
      .map((p) => p.prepareStep)
      .filter((f): f is NonNullable<AgentLoopHooks['prepareStep']> =>
        Boolean(f),
      );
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
}
