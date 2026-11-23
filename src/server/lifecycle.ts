/**
 * Headless Server 生命周期编排
 * 提供可测试的优雅关闭流程与就绪状态标记
 */

import { logError, logInfo, logWarn } from './logger';

/** 关闭步骤 */
export interface ShutdownStep {
  /** 步骤名称，仅用于日志 */
  name: string;
  /** 执行清理动作 */
  run: () => void | Promise<void>;
}

/** 关闭编排选项 */
export interface ShutdownOrchestratorOptions {
  /** 按顺序执行的清理步骤 */
  steps: ShutdownStep[];
  /** 超时强制退出时间（毫秒），默认 10000 */
  timeoutMs?: number;
  /** 进程退出函数，测试可注入 */
  exit?: (code: number) => void;
  /** 强制退出前清理回调，用于终止悬挂子进程 */
  onForceExit?: () => void;
}

/** 关闭编排器 */
export interface ShutdownOrchestrator {
  /** 执行关闭流程 */
  shutdown: (signal: string) => Promise<void>;
  /** 是否已进入关闭流程 */
  isShuttingDown: () => boolean;
}

/** 服务是否进入关闭流程 */
let shuttingDown = false;

/**
 * 标记服务进入关闭流程
 */
export const markShuttingDown = (): void => {
  shuttingDown = true;
};

/**
 * 查询服务是否进入关闭流程
 * @returns 是否关闭中
 */
export const isShuttingDown = (): boolean => shuttingDown;

/**
 * 复位关闭状态，仅测试使用
 */
export const resetShutdownState = (): void => {
  shuttingDown = false;
};

/**
 * 提取异常文本
 * @param error 异常
 * @returns 文本
 */
const toMessage = (error: unknown): string => {
  return error instanceof Error ? error.message : String(error);
};

/**
 * 创建关闭编排器
 * 保证幂等、逐个步骤隔离异常，并在超时后强制退出
 * @param options 编排选项
 * @returns 编排器
 */
export const createShutdownOrchestrator = (
  options: ShutdownOrchestratorOptions,
): ShutdownOrchestrator => {
  const timeoutMs = options.timeoutMs ?? 10000;
  const exit = options.exit ?? ((code: number): void => process.exit(code));
  let running = false;
  let exited = false;

  /**
   * 只执行一次退出，避免超时与正常完成重复退出
   * @param code 退出码
   */
  const finish = (code: number): void => {
    if (exited) {
      return;
    }
    exited = true;
    exit(code);
  };

  /**
   * 依次执行清理步骤
   * @param signal 结束信号
   */
  const shutdown = async (signal: string): Promise<void> => {
    if (running) {
      logInfo(`shutdown already in progress, ignoring ${signal}`);
      return;
    }
    running = true;
    markShuttingDown();
    logInfo(`received ${signal}, shutting down`);
    const timer = setTimeout(() => {
      logWarn(`shutdown timed out after ${timeoutMs}ms, forcing exit`);
      try {
        options.onForceExit?.();
      } catch (error) {
        logError(`shutdown force cleanup failed: ${toMessage(error)}`);
      }
      finish(1);
    }, timeoutMs);
    timer.unref();

    for (const step of options.steps) {
      try {
        await step.run();
      } catch (error) {
        logError(`shutdown step failed: ${step.name}: ${toMessage(error)}`);
      }
    }

    clearTimeout(timer);
    logInfo('shutdown complete');
    finish(0);
  };

  return {
    shutdown,
    isShuttingDown: () => running || shuttingDown,
  };
};
