/**
 * perfWatchdogRuntime — 主进程性能看门狗单例与接入入口。
 *
 * 口径：
 * - 启动时立即采样 heap/handles，之后按低频 unref 定时器周期采样；
 * - 启动耗时只在进程内首个后端就绪点记录一次，避免多窗口重复抬高样本；
 * - RPC/索引/LSP 由调用方通过 recordPerfSample 写入同一有界窗口。
 */

import { aiLogger } from '../../logger';
import type { PerfSampleDimensions } from './perfDimensions';
import { readEventLoopDelayMs, startEventLoopMonitor, stopEventLoopMonitor } from './perfEventLoopMonitor';
import {
  PerfWatchdog,
  type PerfAlert,
  type PerfAlertLogger,
  type PerfMetricName,
  type PerfRuntimeSample,
  type PerfWatchdogRawSamples,
  type PerfThresholdEvaluation,
  type PerfWatchdogSnapshot,
} from './perfWatchdogCore';

/** 看门狗单例 */
let watchdogInstance: PerfWatchdog | null = null;
/** 启动耗时是否已记录 */
let startupRecorded = false;
/** 事件循环监视是否已随看门狗启动 */
let eventLoopMonitorStarted = false;

/** 统一告警日志出口 */
const runtimeLogger: PerfAlertLogger = {
  warn: (message, meta) => aiLogger.warn(message, meta),
};

/** 获取看门狗单例（首次调用创建） */
export function getPerfWatchdog(): PerfWatchdog {
  if (!watchdogInstance) {
    watchdogInstance = new PerfWatchdog({
      logger: runtimeLogger,
      // info 周期采样 tick 并入事件循环延迟（监视器未启动时返回 undefined，指标窗口保持空）
      sampleEventLoop: readEventLoopDelayMs,
    });
  }
  return watchdogInstance;
}

/** 启动看门狗（幂等） */
export function startPerfWatchdog(): PerfWatchdog {
  const watchdog = getPerfWatchdog();
  watchdog.start();
  // info 随看门狗启动事件循环监视：失败静默降级（eventloop 采样缺省，看门狗其余指标不受影响）
  if (!eventLoopMonitorStarted) {
    eventLoopMonitorStarted = startEventLoopMonitor();
  }
  return watchdog;
}

/** 停止看门狗并清理定时器 */
export function stopPerfWatchdog(): void {
  watchdogInstance?.stop();
  if (eventLoopMonitorStarted) {
    stopEventLoopMonitor();
    eventLoopMonitorStarted = false;
  }
}

/** 重置单例（测试/关闭流程使用） */
export function resetPerfWatchdog(): void {
  watchdogInstance?.stop();
  watchdogInstance = null;
  startupRecorded = false;
  if (eventLoopMonitorStarted) {
    stopEventLoopMonitor();
    eventLoopMonitorStarted = false;
  }
}

/** 记录一条指标样本（可选维度） */
export function recordPerfSample(
  metric: PerfMetricName,
  value: number,
  dimensions?: PerfSampleDimensions,
): PerfThresholdEvaluation {
  return getPerfWatchdog().record(metric, value, dimensions);
}

/** 记录启动耗时（进程内只记录首次） */
export function recordStartupPerfSample(durationMs: number): PerfThresholdEvaluation | null {
  if (startupRecorded) {
    return null;
  }
  startupRecorded = true;
  return getPerfWatchdog().record('startup', durationMs);
}

/** 主动执行一次运行时资源采样 */
export function samplePerfRuntimeStats(): PerfRuntimeSample {
  return getPerfWatchdog().sampleRuntimeStats();
}

/** 读取看门狗快照 */
export function readPerfWatchdogSnapshot(): PerfWatchdogSnapshot {
  return getPerfWatchdog().snapshot();
}

/** 读取看门狗窗口内原始采样（供导出 JSON/CSV） */
export function readPerfWatchdogRawSamples(): PerfWatchdogRawSamples {
  return getPerfWatchdog().exportRawSamples();
}

/** 订阅看门狗告警 */
export function subscribePerfWatchdogAlerts(listener: (alert: PerfAlert) => void): () => void {
  return getPerfWatchdog().onAlert(listener);
}
