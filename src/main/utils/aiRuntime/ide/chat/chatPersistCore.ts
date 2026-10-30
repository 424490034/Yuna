/**
 * 防抖持久化核心：合并高频写入为窗口内最后一次落盘（threadStore 的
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

/** 计算线程消息签名（长度 + 末条 id）：追加/截断/重写末条均改变签名 */
export function computeThreadMessageSignature(
  messages: readonly { id?: string }[] | undefined
): string {
  const list = messages ?? [];
  return `${list.length}:${list[list.length - 1]?.id ?? ''}`;
}

/**
 * 线程消息变更差分（纯核心）：按签名比对快照消息与已镜像缓存，
 * 返回变更线程（追加/截断/重写/新增）、消失线程（删除）与下一版签名缓存。
 * 供 JSONL 镜像去重与「消息变更即关键落盘」判定共用同一份事实。
 */
export function diffThreadMessageChanges(
  messagesByThread: Record<string, readonly { id?: string }[] | undefined>,
  prevSignatures: ReadonlyMap<string, string>
): {
  /** 消息签名相对缓存发生变化的线程（需镜像与立即落盘） */
  changedThreadIds: string[];
  /** 已从快照消失的线程（需清理镜像缓存） */
  removedThreadIds: string[];
  /** 差分后的下一版签名缓存 */
  nextSignatures: Map<string, string>;
} {
  const nextSignatures = new Map(prevSignatures);
  const changedThreadIds: string[] = [];
  // info 遍历快照线程：签名变化即记为变更（覆盖新增/追加/截断/重写末条）
  for (const [threadId, messages] of Object.entries(messagesByThread)) {
    const signature = computeThreadMessageSignature(messages);
    if (nextSignatures.get(threadId) === signature) {
      continue;
    }
    nextSignatures.set(threadId, signature);
    changedThreadIds.push(threadId);
  }
  const removedThreadIds: string[] = [];
  // info 快照中消失的线程从缓存清除并记为移除（文件删除由线程删除路径处理）
  for (const threadId of [...nextSignatures.keys()]) {
    if (threadId in messagesByThread) {
      continue;
    }
    nextSignatures.delete(threadId);
    removedThreadIds.push(threadId);
  }
  return { changedThreadIds, removedThreadIds, nextSignatures };
}
