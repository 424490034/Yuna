// info 单会话维护任务：删除与回放数据剥离在同一任务内完成，写盘前校验取消信号

import * as fs from 'node:fs/promises';

import { releaseSessionColdStore } from './sessionColdStowCore';
import { applySessionStrip, planSessionStripFile } from './sessionStripHost';
import { removeViewBreakIndex } from './sessionViewBreakIndex';

/** 维护目标（来自磁盘扫描） */
export interface SessionMaintenanceTarget {
  /** 线程 id */
  threadId: string;
  /** 会话文件绝对路径 */
  file: string;
  /** 是否活跃 */
  active: boolean;
}

/** 单会话任务选项 */
export interface SessionMaintenanceTaskOptions {
  /** 可清理的线程 id */
  removable: readonly string[];
  /** 当前时间 */
  now: number;
  /** 是否启用回放数据剥离 */
  stripEnabled: boolean;
  /** 剥离空闲天数 */
  stripIdleDays: number;
  /** 是否落盘剥离 */
  stripApply: boolean;
}

/** 剥离统计 */
export interface SessionTaskStripOutcome {
  /** 是否计划剥离 */
  wouldStrip: boolean;
  /** 是否实际改写 */
  stripped: boolean;
  /** 剥离记录数 */
  records: number;
  /** 减少字节数 */
  bytes: number;
  /** 是否活跃跳过 */
  skippedActive: boolean;
  /** 失败说明 */
  error?: string;
}

/** 单会话任务结果 */
export interface SessionTaskOutcome {
  /** 是否已删除 */
  removed: boolean;
  /** 关键失败说明 */
  error?: string;
  /** 剥离统计（未启用时 undefined） */
  strip?: SessionTaskStripOutcome;
}

/** 取错误描述 */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 构造中止错误（任务在写盘前收到取消时抛出） */
function createAbortError(): Error {
  const error = new Error('session maintenance task aborted');
  error.name = 'AbortError';
  return error;
}

/** 中止时立即抛出，避免取消后继续写盘 */
function assertNotAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw createAbortError();
  }
}

/**
 * 执行单个会话的删除与剥离
 *
 * @param target 会话目标
 * @param options 删除范围与剥离配置
 * @param signal 取消信号
 * @returns 删除与剥离结果
 */
export async function runSessionMaintenanceTask(
  target: SessionMaintenanceTarget,
  options: SessionMaintenanceTaskOptions,
  signal: AbortSignal,
): Promise<SessionTaskOutcome> {
  assertNotAborted(signal);
  const outcome: SessionTaskOutcome = { removed: false };
  if (options.removable.includes(target.threadId)) {
    try {
      await fs.rm(target.file, { force: true });
      // info 会话文件已删除：释放其冷存储 spill 与常驻句柄，避免 Windows 句柄与文件残留
      releaseSessionColdStore(target.file);
      // info 会话文件删除后同步清理视图破坏索引，避免残留偏移被后续复用
      await removeViewBreakIndex(target.file);
      outcome.removed = true;
    } catch (error) {
      // info 删除失败留待下次维护，不影响其余会话
      outcome.error = `${target.file}: ${errorMessage(error)}`;
    }
  }
  if (!options.stripEnabled) {
    return outcome;
  }
  const strip: SessionTaskStripOutcome = {
    wouldStrip: false,
    stripped: false,
    records: 0,
    bytes: 0,
    skippedActive: target.active,
  };
  outcome.strip = strip;
  // info 活跃会话或本轮已删除的会话不规划剥离（与逐文件扫描口径一致）
  if (target.active || outcome.removed) {
    return outcome;
  }
  assertNotAborted(signal);
  try {
    const plan = await planSessionStripFile({
      file: target.file,
      now: options.now,
      idleDays: options.stripIdleDays,
    });
    if (!plan) {
      return outcome;
    }
    strip.wouldStrip = true;
    strip.records = plan.plan.records;
    strip.bytes = plan.plan.strippedBytes;
    if (options.stripApply) {
      assertNotAborted(signal);
      strip.stripped = await applySessionStrip(plan);
      if (!strip.stripped) {
        strip.error = `${target.file}: 规划后文件已变化，跳过改写`;
      }
    }
  } catch (error) {
    // info 中止异常继续上抛，由队列按取消处理
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    strip.error = `${target.file}: ${errorMessage(error)}`;
  }
  return outcome;
}
