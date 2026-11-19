/**
 * JS 渲染租约核心
 * 页面关闭带硬截止；未能确认关闭的页面登记为孤儿，下次渲染前重试回收，避免泄漏隐藏页
 */

// 渲染页面目标
export interface RenderLeaseTarget {
  // 页面唯一标识（渲染分区/会话键）
  key: string;
  // 关闭动作（可同步或异步）
  close: () => void | Promise<void>;
}

// 租约选项
export interface RenderLeaseOptions {
  // 页面目标
  target: RenderLeaseTarget;
  // 关闭截止（毫秒）
  closeTimeoutMs: number;
}

// 关闭结果
export interface RenderLeaseOutcome {
  // 是否确认关闭
  confirmed: boolean;
  // 是否因截止未确认
  timedOut: boolean;
}

// 孤儿页面登记（key → 关闭动作）
const orphanedRenders = new Map<string, () => void | Promise<void>>();

/**
 * 关闭页面并在截止内等待确认
 * @param options 页面目标与关闭截止
 * @returns 关闭结果
 */
export async function closeRenderLease(options: RenderLeaseOptions): Promise<RenderLeaseOutcome> {
  const { target, closeTimeoutMs } = options;
  const key = target.key;
  // info 关闭动作允许异步；拒绝不阻塞租约结算
  const closing = Promise.resolve()
    .then(() => target.close())
    .then(
      () => true,
      () => false,
    );
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), Math.max(0, closeTimeoutMs));
  });
  const confirmed = await Promise.race([closing, timeout]);
  if (timer) {
    clearTimeout(timer);
  }
  if (confirmed) {
    orphanedRenders.delete(key);
  } else {
    orphanedRenders.set(key, target.close);
  }
  return { confirmed, timedOut: !confirmed };
}

/**
 * 在租约内运行任务，结束后必定尝试关闭页面
 * @param options 页面目标与关闭截止
 * @param task 实际渲染任务
 * @returns 任务结果
 */
export async function withRenderLease<T>(
  options: RenderLeaseOptions,
  task: () => Promise<T>,
): Promise<T> {
  try {
    return await task();
  } finally {
    await closeRenderLease(options);
  }
}

/**
 * 重试回收孤儿页面
 * @param closeTimeoutMs 单页关闭截止（毫秒）
 * @returns 成功回收数量
 */
export async function retryOrphanedRenderLeases(closeTimeoutMs: number): Promise<number> {
  const entries = [...orphanedRenders.entries()];
  let recovered = 0;
  for (const [key, close] of entries) {
    const outcome = await closeRenderLease({ target: { key, close }, closeTimeoutMs });
    if (outcome.confirmed) {
      recovered += 1;
    }
  }
  return recovered;
}

/**
 * 当前登记的孤儿页面数
 * @returns 孤儿数量
 */
export function getOrphanedRenderLeaseCount(): number {
  return orphanedRenders.size;
}

/**
 * 清空孤儿登记（测试隔离用）
 */
export function resetRenderLeaseRegistryForTest(): void {
  orphanedRenders.clear();
}
