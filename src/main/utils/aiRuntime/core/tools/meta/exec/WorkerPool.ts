// info Worker 池（容量 1，长期复用）
// info 单 worker 串行执行，避免并发污染 sandbox 状态
// info 职责：复用 worker、失效重建、空闲回收

import { Worker } from 'worker_threads';
import type { WorkerPoolOptions, WorkerResourceLimits } from './types';
import { buildWorkerSource } from './workerSource';
import { TOOL_EXEC_CONSTANTS } from './constants';
import { aiLogger } from '../../../../../logger';

// info Worker 池单例
// info 容量固定为 1，acquire 串行执行（并发 acquire 时排队）
export class WorkerPool {
  // info 当前活跃 worker
  private activeWorker: Worker | null = null;

  // info worker 是否健康（exit/error 后置为 false，acquire 时检查并重建）
  private workerHealthy = false;

  // info 空闲超时定时器（达到时间未使用则自动 terminate）
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  // info 空闲超时配置（毫秒）
  private readonly idleTimeoutMs: number;

  // info worker 资源限制配置
  private readonly resourceLimits: WorkerResourceLimits;

  constructor(options?: WorkerPoolOptions) {
    this.idleTimeoutMs =
      options?.idleTimeoutMs ?? TOOL_EXEC_CONSTANTS.IDLE_TIMEOUT_MS;
    this.resourceLimits =
      options?.resourceLimits ?? TOOL_EXEC_CONSTANTS.RESOURCE_LIMITS;
  }

  // info 获取一个 worker（复用或新建）
  // info 若 worker 失效（已退出/异常）则自动重建
  async acquire(): Promise<Worker> {
    // info 检查现有 worker 健康状态
    if (this.activeWorker && !this.workerHealthy) {
      aiLogger.info('[ToolExecPool] 检测到 worker 失效，重建中...');
      await this.terminateActive();
    }

    // info 取消空闲回收
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }

    if (!this.activeWorker) {
      this.activeWorker = this.createWorker();
      aiLogger.info('[ToolExecPool] 新建 worker');
    }

    this.workerHealthy = true;
    return this.activeWorker;
  }

  // info 归还 worker 到池中（启动空闲回收计时）
  release(_worker: Worker): void {
    // info 启动空闲超时计时
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
    }
    this.idleTimer = setTimeout(() => {
      aiLogger.info(
        `[ToolExecPool] 空闲 ${this.idleTimeoutMs}ms，自动回收 worker`,
      );
      void this.terminateActive();
    }, this.idleTimeoutMs);
    // info 不阻塞主进程退出
    this.idleTimer.unref();
  }

  // info 销毁池中所有 worker
  async dispose(): Promise<void> {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    await this.terminateActive();
  }

  // info 当前活跃 worker 数量
  get size(): number {
    return this.activeWorker ? 1 : 0;
  }

  // info 创建新 worker（覆盖此方法可注入测试用 worker）
  // info 使用 eval: true 加载字符串源码，无需独立 .js 文件
  protected createWorker(): Worker {
    const source = buildWorkerSource();
    const worker = new Worker(source, {
      eval: true,
      resourceLimits: this.resourceLimits,
      // info 不暴露 process.env 给 worker
      env: {},
      // info 不暴露 stdout/stderr（worker 内 console 已捕获为 postMessage）
      stdout: false,
      stderr: false,
    });

    // info worker 异常退出 → 标记失效
    worker.on('error', (err) => {
      aiLogger.error(`[ToolExecPool] worker error: ${err.message}`);
      this.workerHealthy = false;
    });

    worker.on('exit', (code) => {
      aiLogger.warn(`[ToolExecPool] worker exit, code=${code}`);
      this.workerHealthy = false;
      this.activeWorker = null;
    });

    return worker;
  }

  // info terminate 当前活跃 worker 并清理状态
  private async terminateActive(): Promise<void> {
    const worker = this.activeWorker;
    this.activeWorker = null;
    this.workerHealthy = false;
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // info terminate 失败忽略（worker 可能已退出）
      }
    }
  }
}
