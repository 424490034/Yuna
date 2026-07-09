import { randomUUID } from 'crypto';
import type {
  EdgeFaviconRefreshPriority,
  EdgeFaviconTaskQueueStats,
  FaviconTaskItem,
} from '../../../types/edge/faviconCache';
import {
  FAVICON_DEDUP_WINDOW_MS,
  FAVICON_MAX_CONCURRENCY,
  FAVICON_MAX_RETRY,
  FAVICON_QUEUE_MAX_SIZE,
} from './faviconConstants';

// info 任务处理器签名(完成后通过回调通知批量任务进度)
export type FaviconTaskHandler = (task: FaviconTaskItem) => Promise<{ success: boolean }>;

// info 去重记录项
interface DedupRecord {
  // info 任务ID
  taskId: string;
  // info 入队时间(毫秒)
  enqueuedAt: number;
}

// info Favicon 抓取任务队列(并发控制 + 去重 + 重试 + 按 batch 取消)
class FaviconTaskQueueClass {
  // info 待处理任务列表
  private queue: FaviconTaskItem[] = [];

  // info 正在处理的任务数
  private running = 0;

  // info 任务处理器(由 FaviconService 注入)
  private handler: FaviconTaskHandler | null = null;

  // info 去重记录(pageUrl -> 入队信息)
  private dedupMap = new Map<string, DedupRecord>();

  // info 今日已完成数(每日 0 点重置)
  private completedToday = 0;

  // info 今日日期(用于按日重置)
  private todayDateKey = this.getDateKey(Date.now());

  // info 上一次 completedToday 的日期 key
  private lastResetDateKey = this.todayDateKey;

  // info 运行中的任务 taskId 集合(用于 cancel 时识别)
  private runningTaskIds = new Set<string>();

  // info 设置任务处理器
  setHandler(handler: FaviconTaskHandler): void {
    this.handler = handler;
  }

  // info 添加任务到队列
  async add(params: {
    pageUrl: string;
    hintFaviconUrl?: string;
    force?: boolean;
    priority?: EdgeFaviconRefreshPriority;
    batchTaskId?: string;
  }): Promise<{ queued: boolean; taskId?: string; duplicate?: boolean }> {
    const now = Date.now();
    this.tryResetDailyCounters(now);

    // info 检查去重窗口
    const dedupRecord = this.dedupMap.get(params.pageUrl);
    if (dedupRecord) {
      const elapsed = now - dedupRecord.enqueuedAt;
      if (elapsed < FAVICON_DEDUP_WINDOW_MS) {
        return { queued: true, taskId: dedupRecord.taskId, duplicate: true };
      }
      this.dedupMap.delete(params.pageUrl);
    }

    // info 队列已满
    const totalPending = this.queue.length;
    if (totalPending >= FAVICON_QUEUE_MAX_SIZE) {
      return { queued: false };
    }

    const taskId = `favicon-task-${randomUUID()}`;
    const task: FaviconTaskItem = {
      taskId,
      pageUrl: params.pageUrl,
      hintFaviconUrl: params.hintFaviconUrl,
      force: params.force ?? false,
      retryCount: 0,
      priority: params.priority ?? 'normal',
      batchTaskId: params.batchTaskId,
    };

    // info 高优先级插入队首
    if (task.priority === 'high') {
      this.queue.unshift(task);
    } else {
      this.queue.push(task);
    }

    this.dedupMap.set(params.pageUrl, { taskId, enqueuedAt: now });

    // info 触发调度
    this.schedule();

    return { queued: true, taskId };
  }

  // info 调度任务执行
  private schedule(): void {
    while (this.running < FAVICON_MAX_CONCURRENCY && this.queue.length > 0) {
      const task = this.queue.shift();
      if (!task) {
        break;
      }
      this.running += 1;
      this.runningTaskIds.add(task.taskId);
      this.executeTask(task)
        .catch(() => {
          // info 单任务异常不影响整体调度(已在 executeTask 内捕获)
        })
        .finally(() => {
          this.running -= 1;
          this.completedToday += 1;
          this.runningTaskIds.delete(task.taskId);
          this.dedupMap.delete(task.pageUrl);
          this.schedule();
        });
    }
  }

  // info 执行单个任务(含重试,通过返回值通知成败)
  private async executeTask(task: FaviconTaskItem): Promise<void> {
    if (!this.handler) {
      return;
    }

    let lastResult: { success: boolean } = { success: false };

    for (let attempt = 0; attempt <= FAVICON_MAX_RETRY; attempt += 1) {
      try {
        lastResult = await this.handler(task);
        if (lastResult.success) {
          return;
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.warn(`Favicon task exception: ${task.pageUrl}`, error);
      }
    }

    // info 重试次数用尽,结果已在 lastResult 中(由 handler 决定)
    void lastResult;
  }

  // info 获取队列状态
  getStats(): EdgeFaviconTaskQueueStats {
    this.tryResetDailyCounters(Date.now());

    return {
      pending: this.queue.length,
      running: this.running,
      completedToday: this.completedToday,
    };
  }

  // info 按 batchTaskId 取消任务(仅取消该批量任务的待处理任务,不影响其他任务)
  cancelByBatchTaskId(batchTaskId: string): { cancelledCount: number } {
    let cancelledCount = 0;

    // info 过滤队列,移除属于该 batchTaskId 的任务
    const remaining: FaviconTaskItem[] = [];
    this.queue.forEach((task) => {
      if (task.batchTaskId === batchTaskId) {
        cancelledCount += 1;
        this.dedupMap.delete(task.pageUrl);
      } else {
        remaining.push(task);
      }
    });
    this.queue = remaining;

    return { cancelledCount };
  }

  // info 按日重置计数器
  private tryResetDailyCounters(now: number): void {
    const dateKey = this.getDateKey(now);
    if (dateKey !== this.lastResetDateKey) {
      this.completedToday = 0;
      this.lastResetDateKey = dateKey;
    }
  }

  // info 获取日期 key(YYYY-MM-DD)
  private getDateKey(timestamp: number): string {
    const date = new Date(timestamp);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
  }
}

// info 全局单例
export const FaviconTaskQueue = new FaviconTaskQueueClass();
