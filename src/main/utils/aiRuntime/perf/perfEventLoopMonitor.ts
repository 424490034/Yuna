/**
 * perfEventLoopMonitor — 主进程事件循环延迟监视（perf_hooks.monitorEventLoopDelay）。
 *
 * 口径：
 * - Node 原生直方图按采样周期（默认 30s，与看门狗采样周期一致）窗口化：
 *   每个窗口先 reset 再取上一窗口的 P99 纳秒值折算毫秒；
 * - 采样点不产生额外 IO，监视器自身 enable() 后由 Node 内部驱动；
 * - 监视器句柄 unref，不阻塞进程退出。
 */

import { monitorEventLoopDelay, type IntervalHistogram } from 'node:perf_hooks';

/** 默认直方图窗口周期（毫秒）：与看门狗运行时采样间隔一致 */
export const DEFAULT_EVENT_LOOP_WINDOW_MS = 30 * 1000;

/** 事件循环延迟监视器（模块级单例；enable 失败时静默降级为不可用） */
let histogram: IntervalHistogram | null = null;
/** 直方图是否处于可用状态 */
let enabled = false;

/** 启动事件循环延迟监视（幂等；失败返回 false，调用方按缺省采样处理） */
export function startEventLoopMonitor(): boolean {
  if (enabled) {
    return true;
  }
  try {
    histogram = monitorEventLoopDelay({ resolution: 20 });
    histogram.enable();
    // info 直方图句柄不阻塞退出（部分 TS lib 未声明 unref，运行时存在）
    (histogram as unknown as { unref?: () => void }).unref?.();
    enabled = true;
    return true;
  } catch {
    histogram = null;
    enabled = false;
    return false;
  }
}

/** 停止监视并释放直方图（测试/关闭流程使用） */
export function stopEventLoopMonitor(): void {
  if (histogram) {
    try {
      histogram.disable();
    } catch {
      // info 已失效直方图 disable 异常静默
    }
  }
  histogram = null;
  enabled = false;
}

/**
 * 读取当前窗口的事件循环延迟（毫秒）。
 * 取本窗口累计 P99 后 reset 开启下一窗口；样本数过少（窗口刚开启）返回 undefined 由调用方跳过。
 */
export function readEventLoopDelayMs(): number | undefined {
  if (!enabled || !histogram) {
    return undefined;
  }
  try {
    /** 样本总数过少：窗口刚开启，无代表性 */
    if (histogram.count < 10) {
      return undefined;
    }
    /** 纳秒 → 毫秒（P99） */
    const p99Ms = histogram.percentile(99) / 1e6;
    histogram.reset();
    return Number.isFinite(p99Ms) ? p99Ms : undefined;
  } catch {
    return undefined;
  }
}
