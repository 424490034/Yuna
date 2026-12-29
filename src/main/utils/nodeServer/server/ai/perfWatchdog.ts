// info 性能看门狗诊断快照：只读读取总览与分维 P95/阈值/告警/抑制次数

import type { PerfWatchdogSnapshot } from '../../../aiRuntime/perf/perfWatchdogCore';
import type { PerfWatchdogRawSamples } from '../../../aiRuntime/perf/perfWatchdogCore';
import {
  readPerfWatchdogRawSamples,
  readPerfWatchdogSnapshot,
} from '../../../aiRuntime/perf/perfWatchdogRuntime';

/** 快照读取成功结果 */
export interface PerfWatchdogSnapshotOk {
  /** 结果状态 */
  status: 'ok';
  /** 有界只读快照 */
  snapshot: PerfWatchdogSnapshot;
}

/** 快照读取失败结果 */
export interface PerfWatchdogSnapshotError {
  /** 结果状态 */
  status: 'error';
  /** 明确失败原因 */
  message: string;
}

/** 快照读取 RPC 结果 */
export type PerfWatchdogSnapshotResult = PerfWatchdogSnapshotOk | PerfWatchdogSnapshotError;

/** 原始采样读取成功结果 */
export interface PerfWatchdogRawSamplesOk {
  /** 结果状态 */
  status: 'ok';
  /** 窗口内原始采样 */
  samples: PerfWatchdogRawSamples;
}

/** 原始采样读取失败结果 */
export interface PerfWatchdogRawSamplesError {
  /** 结果状态 */
  status: 'error';
  /** 明确失败原因 */
  message: string;
}

/** 原始采样读取 RPC 结果 */
export type PerfWatchdogRawSamplesResult =
  | PerfWatchdogRawSamplesOk
  | PerfWatchdogRawSamplesError;

/** 读取看门狗快照；异常转为明确错误，不向调用方抛出 */
export async function readPerfWatchdogSnapshotHandler(): Promise<PerfWatchdogSnapshotResult> {
  try {
    return { status: 'ok', snapshot: readPerfWatchdogSnapshot() };
  } catch (error) {
    return {
      status: 'error',
      message: error instanceof Error ? error.message : '性能快照读取失败',
    };
  }
}

/** 读取看门狗原始采样；异常转为明确错误，不向调用方抛出 */
export async function readPerfWatchdogRawSamplesHandler(): Promise<PerfWatchdogRawSamplesResult> {
  try {
    return { status: 'ok', samples: readPerfWatchdogRawSamples() };
  } catch (error) {
    return {
      status: 'error',
      message: error instanceof Error ? error.message : '性能原始采样读取失败',
    };
  }
}
