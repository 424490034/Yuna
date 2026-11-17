/**
 * JS 渲染租约测试 — 关闭截止、孤儿登记与重试回收（无真实浏览器）
 * @jest-environment node
 */
import {
  closeRenderLease,
  getOrphanedRenderLeaseCount,
  resetRenderLeaseRegistryForTest,
  retryOrphanedRenderLeases,
  withRenderLease,
} from '../jsRenderLeaseCore';

describe('jsRenderLeaseCore 页面关闭', () => {
  beforeEach(() => {
    resetRenderLeaseRegistryForTest();
  });

  it('关闭成功时确认回收且不登记孤儿', async () => {
    const close = jest.fn();
    const outcome = await closeRenderLease({
      target: { key: 'page-a', close },
      closeTimeoutMs: 50,
    });
    expect(outcome.confirmed).toBe(true);
    expect(outcome.timedOut).toBe(false);
    expect(close).toHaveBeenCalledTimes(1);
    expect(getOrphanedRenderLeaseCount()).toBe(0);
  });

  it('关闭卡死时按截止返回并登记孤儿', async () => {
    const startedAt = Date.now();
    const outcome = await closeRenderLease({
      target: {
        key: 'page-b',
        close: () => new Promise<void>(() => undefined),
      },
      closeTimeoutMs: 20,
    });
    expect(outcome.confirmed).toBe(false);
    expect(outcome.timedOut).toBe(true);
    expect(Date.now() - startedAt).toBeLessThan(1_000);
    expect(getOrphanedRenderLeaseCount()).toBe(1);
  });

  it('重试孤儿页成功后清除登记', async () => {
    let attempts = 0;
    await closeRenderLease({
      target: {
        key: 'page-c',
        close: () => {
          attempts += 1;
          return attempts === 1 ? new Promise<void>(() => undefined) : undefined;
        },
      },
      closeTimeoutMs: 20,
    });
    expect(getOrphanedRenderLeaseCount()).toBe(1);
    const recovered = await retryOrphanedRenderLeases(50);
    expect(recovered).toBe(1);
    expect(getOrphanedRenderLeaseCount()).toBe(0);
  });

  it('withRenderLease 在任务失败时仍执行关闭', async () => {
    const close = jest.fn();
    await expect(
      withRenderLease(
        { target: { key: 'page-d', close }, closeTimeoutMs: 50 },
        async () => Promise.reject(new Error('render failed')),
      ),
    ).rejects.toThrow('render failed');
    expect(close).toHaveBeenCalledTimes(1);
    expect(getOrphanedRenderLeaseCount()).toBe(0);
  });
});
