/** 压缩前记忆召回惰性加载：按需召回、取消短路与失败静默 */
import { createDeferredMemoryRecall } from './compactionMemoryRecallCore';

describe('compactionMemoryRecallCore', () => {
  it('未调用前不召回，调用后同一结果只召回一次', async () => {
    const recall = jest.fn(async () => 'memory-context');
    const load = createDeferredMemoryRecall({ recall });

    expect(recall).not.toHaveBeenCalled();
    await expect(load()).resolves.toBe('memory-context');
    await expect(load()).resolves.toBe('memory-context');
    expect(recall).toHaveBeenCalledTimes(1);
  });

  it('已中止时跳过召回', async () => {
    const controller = new AbortController();
    controller.abort();
    const recall = jest.fn(async () => 'memory-context');
    const load = createDeferredMemoryRecall({ recall, signal: controller.signal });

    await expect(load()).resolves.toBeUndefined();
    expect(recall).not.toHaveBeenCalled();
  });

  it('召回期间中止则丢弃结果', async () => {
    const controller = new AbortController();
    const recall = jest.fn(async (signal?: AbortSignal) => {
      expect(signal).toBe(controller.signal);
      controller.abort();
      return 'memory-context';
    });
    const load = createDeferredMemoryRecall({ recall, signal: controller.signal });

    await expect(load()).resolves.toBeUndefined();
  });

  it('召回失败静默为 undefined', async () => {
    const recall = jest.fn(async () => {
      throw new Error('recall-failed');
    });
    const load = createDeferredMemoryRecall({ recall });

    await expect(load()).resolves.toBeUndefined();
  });
});
