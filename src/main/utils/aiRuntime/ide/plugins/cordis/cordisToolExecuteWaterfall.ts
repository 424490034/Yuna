/**
 * cordisToolExecuteWaterfall — 插件工具执行的 around 包装层（RD10）。
 *
 * 职责：
 *   1. 在工具本体执行前后派发 cordis `tools/execute` waterfall
 *   2. 监听器不调用 `next()` 即短路，直接以其返回值作为本次调用结果
 *   3. 短路回放遵守取消语义：调用方已中止时交还工具本体，避免回放掩盖取消
 *
 * 约束：
 *   - 回放成功只还原 `value`；不还原 additionalContexts / concludesTurn（一次性副作用）
 *   - 宿主无运行时或无人监听时零开销直通工具本体
 *   - 监听器抛错按插件缺陷记录并回退工具本体，不影响宿主
 */
import { aiLogger } from '../../../../logger';
import { getRootCtx } from './cordisRuntime';

/** 工具执行身份（插件监听器可见的最小面） */
export interface CordisToolExecuteExec {
  /** 本次调用标识 */
  callId: string;
  /** 工具名 */
  name: string;
  /** 模型参数 */
  arguments: unknown;
  /** 调用方取消信号 */
  signal: AbortSignal;
  /** 调用所属代理会话面（缺省时插件不可见） */
  agent?: unknown;
}

/** 工具执行结果（宿主归一前形状） */
export interface CordisToolExecuteOutcome {
  /** 是否失败 */
  isError: boolean;
  /** 成功值（isError=false 时有效） */
  value?: unknown;
  /** 失败明细（isError=true 时有效） */
  error?: { message: string };
}

/** around 派发结果 */
export interface CordisToolExecuteDispatchResult {
  /** 是否成功 */
  ok: boolean;
  /** 成功值 */
  value?: unknown;
  /** 失败明细 */
  error?: string;
  /** 是否由监听器短路回放（工具本体未执行） */
  replayed: boolean;
}

/** cordis 事件派发的最小结构契约 */
interface CordisWaterfallContext {
  /** 瀑布式派发（最后一位参数为最内层 next） */
  waterfall: (name: string, ...args: unknown[]) => unknown;
  /** 事件钩子表（用于判断是否有人监听） */
  events?: { _hooks?: Record<string, unknown[]> };
}

/** 是否注册了 `tools/execute` 监听器（无监听时跳过派发） */
function hasExecuteListeners(): boolean {
  const ctx = getRootCtx() as unknown as CordisWaterfallContext | undefined;
  const hooks = ctx?.events?._hooks?.['tools/execute'];
  return Array.isArray(hooks) && hooks.length > 0;
}

/**
 * 把监听器返回值归一为执行结果
 *
 * @param raw 监听器返回值
 * @returns 归一的执行结果
 */
function normalizeOutcome(raw: unknown): CordisToolExecuteOutcome {
  if (raw && typeof raw === 'object') {
    const record = raw as { isError?: unknown; value?: unknown; error?: unknown };
    if (record.isError === true) {
      const error = record.error as { message?: unknown } | undefined;
      const message = typeof error?.message === 'string' ? error.message : '工具执行失败';
      return { isError: true, error: { message } };
    }
    if (record.isError === false) {
      return { isError: false, value: record.value };
    }
  }
  // info 未按契约返回时按成功值处理，避免插件回放结果被整体丢弃
  return { isError: false, value: raw };
}

/**
 * 在 around wrapper 内执行插件工具
 *
 * @param params 执行身份与工具本体
 * @returns 归一后的执行结果
 */
export async function runCordisToolExecuteAround(params: {
  exec: CordisToolExecuteExec;
  body: () => Promise<unknown>;
}): Promise<CordisToolExecuteDispatchResult> {
  /** 工具本体是否已执行（用于识别短路回放） */
  let bodyRan = false;

  // info next 即工具本体：异常转成失败结果，交由监听器决定接受或替换
  const next = async (): Promise<CordisToolExecuteOutcome> => {
    bodyRan = true;
    try {
      return { isError: false, value: await params.body() };
    } catch (error) {
      return {
        isError: true,
        error: { message: error instanceof Error ? error.message : String(error) },
      };
    }
  };

  const ctx = getRootCtx() as unknown as CordisWaterfallContext | undefined;
  if (!ctx || !hasExecuteListeners()) {
    const direct = await next();
    return toDispatchResult(direct, false);
  }

  let outcome: CordisToolExecuteOutcome;
  try {
    outcome = normalizeOutcome(
      await ctx.waterfall('tools/execute', params.exec, next),
    );
  } catch (error) {
    // info 监听器缺陷不阻断工具调用：记录（保留堆栈并压成单行）后回退工具本体
    const detail =
      error instanceof Error ? (error.stack ?? error.message) : String(error);
    aiLogger.warn(`[cordis] tools/execute listener failed: ${detail.replace(/\r?\n/g, ' | ')}`);
    outcome = await next();
  }

  const replayed = !bodyRan;
  // info 取消已生效时不得回放缓存结果，交还工具本体让取消语义如实传播
  if (replayed && params.exec.signal.aborted) {
    return toDispatchResult(await next(), false);
  }
  return toDispatchResult(outcome, replayed);
}

/**
 * 把执行结果转换为派发结果
 *
 * @param outcome 执行结果
 * @param replayed 是否短路回放
 * @returns 派发结果
 */
function toDispatchResult(
  outcome: CordisToolExecuteOutcome,
  replayed: boolean,
): CordisToolExecuteDispatchResult {
  if (outcome.isError) {
    return {
      ok: false,
      error: outcome.error?.message ?? '工具执行失败',
      replayed,
    };
  }
  return { ok: true, value: outcome.value, replayed };
}
