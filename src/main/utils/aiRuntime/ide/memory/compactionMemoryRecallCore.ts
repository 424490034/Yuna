// info 压缩前记忆召回惰性加载：按需召回一次，压缩取消时短路或丢弃结果

// info 惰性召回选项
export interface DeferredMemoryRecallOptions {
  // info 召回实现（可消费中止信号）
  recall: (signal?: AbortSignal) => Promise<string | undefined>;
  // info 压缩轮次中止信号
  signal?: AbortSignal;
}

/**
 * 创建压缩前记忆召回惰性加载器：首次调用才执行召回，结果与失败均只解析一次；
 * 已中止时短路返回 undefined，召回期间中止则丢弃已取回的结果。
 *
 * @param options 召回实现与中止信号
 * @returns 惰性召回函数
 */
export function createDeferredMemoryRecall(
  options: DeferredMemoryRecallOptions,
): () => Promise<string | undefined> {
  // info memo 化召回结果（未调用前保持 undefined）
  let pending: Promise<string | undefined> | undefined;
  return () => {
    // info 压缩已取消：不再发起召回
    if (options.signal?.aborted) {
      return Promise.resolve(undefined);
    }
    pending ??= options
      .recall(options.signal)
      .then((context) => (options.signal?.aborted ? undefined : context))
      .catch(() => undefined);
    return pending;
  };
}
