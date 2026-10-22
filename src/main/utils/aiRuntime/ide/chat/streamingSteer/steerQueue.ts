/**
 * steer 队列（统一接受 / 延迟 / 顺序保证）
 *
 * 口径：
 * - 先进先出（按入队序号）；
 * - 流式期可「接受」（当轮立即注入）；
 * - 一旦本轮被「延迟」，其后到达的 steer **不得同轮注入**（统一延迟到下一轮）；
 * - 新一轮开始（`beginTurn`）解除延迟，按入队顺序继续投递。
 */

/** steer 条目 */
export interface SteerQueueEntry {
  /** 条目 id */
  id: string;
  /** 文本 */
  text: string;
  /** 入队序号（单调递增） */
  sequence: number;
  /** 入队时间 */
  createdAt: number;
}

/** 接受结论 */
export interface SteerAcceptResult {
  /** 处置结果 */
  disposition: 'accepted' | 'delayed' | 'empty';
  /** 被接受的条目（accepted 时有效） */
  entry?: SteerQueueEntry;
}

/** steer 队列 */
export interface SteerQueue {
  /** 入队（返回新条目） */
  enqueue(text: string): SteerQueueEntry;
  /** 尝试接受队首条目（延迟中返回 delayed） */
  accept(): SteerAcceptResult;
  /** 延迟本轮剩余投递 */
  delayCurrentTurn(): void;
  /** 开始新一轮（解除延迟） */
  beginTurn(): void;
  /** 待投递条目（按入队顺序） */
  pending(): SteerQueueEntry[];
  /** 已消费条目（按消费顺序） */
  consumed(): SteerQueueEntry[];
  /** 当前是否处于延迟态 */
  readonly delayed: boolean;
}

/** 默认队列上限 */
export const STEER_QUEUE_MAX_PENDING = 64;

/**
 * 创建 steer 队列
 *
 * @param options 队列选项（容量上限）
 * @returns steer 队列
 */
export function createSteerQueue(options?: { maxPending?: number }): SteerQueue {
  const maxPending = options?.maxPending ?? STEER_QUEUE_MAX_PENDING;
  const queue: SteerQueueEntry[] = [];
  const done: SteerQueueEntry[] = [];
  let sequence = 0;
  let currentTurnDelayed = false;

  const queueApi: SteerQueue = {
    /** 入队（返回新条目） */
    enqueue(text: string): SteerQueueEntry {
      sequence += 1;
      const entry: SteerQueueEntry = {
        id: `steer_${sequence}`,
        text,
        sequence,
        createdAt: Date.now(),
      };
      queue.push(entry);
      // info 容量保护：超出上限时丢弃最旧条目（保留最新引导）
      while (queue.length > maxPending) {
        queue.shift();
      }
      return entry;
    },
    /** 尝试接受队首条目 */
    accept(): SteerAcceptResult {
      if (currentTurnDelayed) {
        return { disposition: 'delayed' };
      }
      const entry = queue.shift();
      if (!entry) {
        return { disposition: 'empty' };
      }
      done.push(entry);
      return { disposition: 'accepted', entry };
    },
    /** 延迟本轮剩余投递 */
    delayCurrentTurn(): void {
      currentTurnDelayed = true;
    },
    /** 开始新一轮（解除延迟） */
    beginTurn(): void {
      currentTurnDelayed = false;
    },
    /** 待投递条目 */
    pending(): SteerQueueEntry[] {
      return [...queue].sort((left, right) => left.sequence - right.sequence);
    },
    /** 已消费条目 */
    consumed(): SteerQueueEntry[] {
      return [...done];
    },
    /** 当前是否处于延迟态 */
    get delayed(): boolean {
      return currentTurnDelayed;
    },
  };
  return queueApi;
}
