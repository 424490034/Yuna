import { aria2Logger } from '../../logger';
import type { Aria2TaskOccurrence } from '../types/monitor';

/** 事件投递消费者 */
export interface Aria2TaskOccurrenceConsumer {
  /** 消费者名称 */
  name: string;
  /** 消费事件 */
  consume: (occurrence: Aria2TaskOccurrence) => void | Promise<void>;
}

/** 事件 outbox 存储依赖 */
export interface Aria2TaskOccurrenceStore {
  /** 查询未投递事件 */
  listUndispatchedTaskOccurrences: (limit?: number) => Aria2TaskOccurrence[];
  /** 标记事件已投递 */
  markTaskOccurrenceDispatched: (
    occurrenceId: string,
    at?: number,
  ) => boolean;
}

/** 事件投递器依赖 */
export interface Aria2TaskOccurrenceDispatcherOptions {
  /** 获取事件存储 */
  getStore: () => Aria2TaskOccurrenceStore;
  /** 事件消费者 */
  consumers: readonly Aria2TaskOccurrenceConsumer[];
  /** 单批最大投递数 */
  batchSize?: number;
  /** 告警日志 */
  warn?: (message: string, error?: unknown) => void;
}

/**
 * 任务终态事件投递器
 * 事件先与历史统计同事务落库，再至少一次投递给所有消费者
 */
export class Aria2TaskOccurrenceDispatcher {
  /** 单批最大投递数 */
  private readonly batchSize: number;

  constructor(
    private readonly options: Aria2TaskOccurrenceDispatcherOptions,
  ) {
    this.batchSize = Math.max(1, Math.floor(options.batchSize ?? 100));
  }

  /**
   * 投递单个事件
   * 所有消费者成功后才标记已投递，失败事件留待下次启动补偿
   * @param occurrence 任务终态事件
   * @returns 是否完成投递
   */
  async dispatch(occurrence: Aria2TaskOccurrence): Promise<boolean> {
    if (this.options.consumers.length === 0) {
      this.warn('任务终态事件没有消费者，保留待投递状态');
      return false;
    }

    const failed: string[] = [];
    for (const consumer of this.options.consumers) {
      try {
        await consumer.consume(occurrence);
      } catch (error) {
        failed.push(consumer.name);
        this.warn(`任务终态事件消费者失败: ${consumer.name}`, error);
      }
    }
    if (failed.length > 0) {
      return false;
    }

    try {
      return this.options
        .getStore()
        .markTaskOccurrenceDispatched(occurrence.occurrenceId);
    } catch (error) {
      this.warn('标记任务终态事件已投递失败', error);
      return false;
    }
  }

  /**
   * 启动时补偿所有未投递事件
   */
  async drain(): Promise<void> {
    try {
      // 分批补偿，整批都失败时停止，避免永久失败事件形成死循环
      for (let pass = 0; pass < 10; pass += 1) {
        const pending = this.options
          .getStore()
          .listUndispatchedTaskOccurrences(this.batchSize);
        if (pending.length === 0) {
          return;
        }
        let dispatched = 0;
        for (const occurrence of pending) {
          if (await this.dispatch(occurrence)) {
            dispatched += 1;
          }
        }
        if (dispatched === 0 || pending.length < this.batchSize) {
          return;
        }
      }
    } catch (error) {
      this.warn('补偿任务终态事件失败', error);
    }
  }

  /**
   * 记录告警
   * @param message 消息
   * @param error 错误
   */
  private warn(message: string, error?: unknown) {
    if (this.options.warn) {
      this.options.warn(message, error);
      return;
    }
    aria2Logger.warn(
      `[Yuna-Aria2] ${message}:`,
      error instanceof Error ? error.message : String(error ?? ''),
    );
  }
}
