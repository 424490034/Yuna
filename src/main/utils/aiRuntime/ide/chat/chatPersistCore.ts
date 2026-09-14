/**
 * 防抖持久化核心：合并高频写入为窗口内最后一次落盘（对齐 Async threadStore 的
 * save() 100ms 防抖语义）。配合"内存权威 + 防抖落盘镜像"模型使用，flush 供
 * 应用退出前兜底，cancel 供清空存储时丢弃挂起写入。
 */

/** 防抖持久化句柄 */
export type DebouncedPersist<T> = {
  /** 提交最新值（重置防抖窗口） */
  push: (value: T) => void;
  /** 立即落盘挂起值（无挂起值时为空操作） */
  flush: () => void;
  /** 丢弃挂起值并取消定时器 */
  cancel: () => void;
  /** 是否存在未落盘的挂起值 */
  hasPending: () => boolean;
};

/**
 * 创建防抖持久化器
 * @param persist 落盘回调（同步语义；窗口到期时以最新挂起值调用一次）
 * @param delayMs 防抖窗口毫秒数
 */
export function createDebouncedPersist<T>(
  persist: (value: T) => void,
  delayMs: number
): DebouncedPersist<T> {
  /** 挂起值（同窗口内多次 push 仅保留最新） */
  let pending: { value: T } | null = null;
  /** 防抖定时器句柄 */
  let timer: ReturnType<typeof setTimeout> | null = null;

  /** 清除当前定时器 */
  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  /** 窗口到期：以最新挂起值落盘一次 */
  const onTimer = (): void => {
    timer = null;
    if (!pending) {
      return;
    }
    const value = pending.value;
    pending = null;
    persist(value);
  };

  return {
    push: (value: T) => {
      pending = { value };
      clearTimer();
      timer = setTimeout(onTimer, delayMs);
    },
    flush: () => {
      clearTimer();
      if (!pending) {
        return;
      }
      const value = pending.value;
      pending = null;
      persist(value);
    },
    cancel: () => {
      clearTimer();
      pending = null;
    },
    hasPending: () => pending !== null,
  };
}
