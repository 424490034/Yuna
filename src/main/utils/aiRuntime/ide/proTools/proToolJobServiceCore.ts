/**
 * proToolJobServiceCore — 专业工具任务服务门面
 *
 * 面向主机提供提交、取消、状态查询、列表与关闭能力；
 * 守卫、调度、执行与历史细节分别由运行时和存储承担。
 */

import type {
  ProToolJobListFilter,
  ProToolJobRequest,
  ProToolJobServiceOptions,
  ProToolJobSnapshot,
} from './proToolJobServiceTypes';
import { ProToolJobRuntime } from './proToolJobRuntimeCore';

/** 导出任务服务类型与默认值 */
export * from './proToolJobServiceTypes';

/** 专业工具任务服务 */
export class ProToolJobService {
  /** 内部任务运行时 */
  private readonly runtime: ProToolJobRuntime;

  /** 创建任务服务 */
  constructor(options: ProToolJobServiceOptions) {
    this.runtime = new ProToolJobRuntime(options);
  }

  /** 当前运行中的任务数 */
  get activeCount(): number {
    return this.runtime.activeCount;
  }

  /** 当前排队任务数 */
  get queuedCount(): number {
    return this.runtime.queuedCount;
  }

  /** 当前保留的任务总数 */
  get size(): number {
    return this.runtime.size;
  }

  /** 提交一次专业工具任务 */
  submit(request: ProToolJobRequest): ProToolJobSnapshot {
    return this.runtime.add(request);
  }

  /** 取消任务：排队任务立即终态，运行任务中止后等待结算 */
  cancel(jobId: string): Promise<ProToolJobSnapshot | null> {
    return this.runtime.cancel(jobId);
  }

  /** 查询单个任务快照 */
  status(jobId: string): ProToolJobSnapshot | null {
    return this.runtime.status(jobId);
  }

  /** 按提交时间倒序列出任务 */
  list(filter?: ProToolJobListFilter): ProToolJobSnapshot[] {
    return this.runtime.list(filter);
  }

  /** 等待任务进入终态 */
  wait(jobId: string): Promise<ProToolJobSnapshot | null> {
    return this.runtime.wait(jobId);
  }

  /** 关闭服务并取消全部未终态任务 */
  dispose(): Promise<void> {
    return this.runtime.dispose();
  }
}

/** 创建专业工具任务服务 */
export function createProToolJobService(options: ProToolJobServiceOptions): ProToolJobService {
  return new ProToolJobService(options);
}
