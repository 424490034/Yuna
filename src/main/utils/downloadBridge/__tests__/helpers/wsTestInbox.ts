/** 测试消息队列 */
export interface TestInbox {
  /** 推入消息 */
  push: (message: Record<string, unknown>) => void;
  /** 读取下一条消息 */
  next: (timeoutMs: number) => Promise<Record<string, unknown>>;
}

/**
 * 创建测试消息队列
 * @returns 消息队列
 */
export const createInbox = (): TestInbox => {
  const queue: Array<Record<string, unknown>> = [];
  const waiters: Array<(message: Record<string, unknown>) => void> = [];
  return {
    push: (message) => {
      const waiter = waiters.shift();
      if (waiter) {
        waiter(message);
        return;
      }
      queue.push(message);
    },
    next: (timeoutMs) => {
      const queued = queue.shift();
      if (queued) {
        return Promise.resolve(queued);
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error('message-timeout'));
        }, timeoutMs);
        waiters.push((message) => {
          clearTimeout(timer);
          resolve(message);
        });
      });
    },
  };
};
