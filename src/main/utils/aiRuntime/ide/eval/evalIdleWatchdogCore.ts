import { resolveEvalIdleTimeoutMs } from './evalLimitsCore';
import { buildIdleTimeoutResult } from './evalResultCore';
import type {
  EvalCellResult,
  EvalIdleWatchdogOptions,
} from './evalTypes';

// 空闲看门狗控制面
export interface EvalIdleWatchdog {
  // 当前生效的空闲阈值
  readonly idleTimeoutMs: number;
  // 记录一次输出或心跳并重置计时
  touch: () => void;
  // 停止计时并清理监听，幂等
  stop: () => void;
  // 是否已触发空闲超时
  hasFired: () => boolean;
}

// 创建空闲看门狗，触发时仅回调一次
export function createEvalIdleWatchdog(options: EvalIdleWatchdogOptions): EvalIdleWatchdog {
  // 底层计时器句柄
  let timer: ReturnType<typeof setTimeout> | null = null;
  // 是否已停止
  let stopped = false;
  // 是否已触发
  let fired = false;

  // 清理底层计时器
  const clear = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  // 重置计时，已停止或已触发时不再武装
  const touch = (): void => {
    if (stopped || fired || options.idleTimeoutMs <= 0) {
      return;
    }
    clear();
    timer = setTimeout(() => {
      timer = null;
      if (stopped || fired) {
        return;
      }
      fired = true;
      options.onIdle();
    }, options.idleTimeoutMs);
    // 不阻止进程退出
    timer.unref?.();
  };

  // 停止看门狗，幂等
  const stop = (): void => {
    if (stopped) {
      return;
    }
    stopped = true;
    clear();
  };

  // 读取是否已触发
  const hasFired = (): boolean => fired;

  return { idleTimeoutMs: options.idleTimeoutMs, touch, stop, hasFired };
}

// 受空闲看门狗保护的执行上下文
export interface EvalIdleRunContext {
  // 合并外部取消与空闲中止的信号
  signal?: AbortSignal;
  // 上报输出或心跳，重置空闲计时
  heartbeat: () => void;
}

// 受空闲看门狗保护的执行参数
export interface EvalIdleGuardedRunOptions {
  // 单元格标识
  cellId: string;
  // 执行开始时间
  startedAt: number;
  // 空闲阈值，未提供时使用默认值
  idleTimeoutMs?: number;
  // 外部取消信号
  signal?: AbortSignal;
  // 实际执行函数，使用合并信号并上报心跳
  execute: (context: EvalIdleRunContext) => Promise<EvalCellResult>;
}

// 在空闲看门狗保护下执行单元格，超时返回结构化非成功结果
export async function runCellWithIdleWatchdog(
  options: EvalIdleGuardedRunOptions,
): Promise<EvalCellResult> {
  // 解析后的空闲阈值
  const idleTimeoutMs = resolveEvalIdleTimeoutMs(options.idleTimeoutMs);
  if (idleTimeoutMs <= 0) {
    return options.execute({ signal: options.signal, heartbeat: () => undefined });
  }
  // 合并外部取消与空闲中止的信号控制器
  const controller = new AbortController();
  // 外部取消信号
  const external = options.signal;
  // 是否由空闲超时触发中止
  let idleFired = false;

  // 创建看门狗，超时后中止执行
  const watchdog = createEvalIdleWatchdog({
    idleTimeoutMs,
    onIdle: () => {
      idleFired = true;
      controller.abort();
    },
  });

  // 转发外部取消并停止看门狗，避免重复中止
  const forwardAbort = (): void => {
    watchdog.stop();
    controller.abort(external?.reason);
  };
  if (external) {
    if (external.aborted) {
      controller.abort(external.reason);
    } else {
      external.addEventListener('abort', forwardAbort, { once: true });
    }
  }
  if (!external?.aborted) {
    watchdog.touch();
  }

  try {
    const result = await options.execute({
      signal: controller.signal,
      heartbeat: watchdog.touch,
    });
    if (idleFired) {
      return buildIdleTimeoutResult(options.cellId, options.startedAt, idleTimeoutMs);
    }
    return result;
  } catch (thrown) {
    if (idleFired) {
      return buildIdleTimeoutResult(options.cellId, options.startedAt, idleTimeoutMs);
    }
    throw thrown;
  } finally {
    watchdog.stop();
    external?.removeEventListener('abort', forwardAbort);
  }
}
