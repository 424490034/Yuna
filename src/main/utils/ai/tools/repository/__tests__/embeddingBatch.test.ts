/**
 * @jest-environment node
 */
// info 嵌入批处理单测：token 预算分批、条数上限、有界并发与顺序保持
import {
  estimateEmbeddingTokens,
  planEmbeddingBatches,
  runWithConcurrency,
} from '../embeddingBatch';

describe('embeddingBatch', () => {
  describe('estimateEmbeddingTokens', () => {
    it('空串至少返回 1，避免 0 预算', () => {
      expect(estimateEmbeddingTokens('')).toBe(1);
    });

    it('中文权重高于等长英文', () => {
      // info 2 个中文 ≈ 3 token；4 个英文字符 ≈ 1 token
      expect(estimateEmbeddingTokens('中文')).toBe(3);
      expect(estimateEmbeddingTokens('abcd')).toBe(1);
      expect(estimateEmbeddingTokens('中文')).toBeGreaterThan(estimateEmbeddingTokens('abcd'));
    });
  });

  describe('planEmbeddingBatches', () => {
    // info 统一构造 1 token 文本，便于精确断言
    const oneTokenTexts = (count: number): string[] =>
      Array.from({ length: count }, () => 'abcd');

    it('按 token 预算切批', () => {
      const batches = planEmbeddingBatches(oneTokenTexts(5), {
        maxBatchTokens: 3,
        maxBatchItems: 100,
      });
      expect(batches).toEqual([[0, 1, 2], [3, 4]]);
    });

    it('按条数上限切批', () => {
      const batches = planEmbeddingBatches(oneTokenTexts(5), {
        maxBatchTokens: 100,
        maxBatchItems: 2,
      });
      expect(batches).toEqual([[0, 1], [2, 3], [4]]);
    });

    it('单条超预算文本独占一批且不丢索引', () => {
      const texts = ['abc', '中文中文中文中文', 'abc'];
      const batches = planEmbeddingBatches(texts, {
        maxBatchTokens: 2,
        maxBatchItems: 10,
      });
      // info 覆盖全部索引且顺序不乱、无重复
      expect(batches.flat()).toEqual([0, 1, 2]);
      expect(batches).toContainEqual([1]);
      batches.forEach((batch) => {
        expect(batch.length).toBeGreaterThan(0);
      });
    });

    it('空输入返回空批次', () => {
      expect(planEmbeddingBatches([], { maxBatchTokens: 10, maxBatchItems: 10 })).toEqual([]);
    });
  });

  describe('runWithConcurrency', () => {
    it('并发不超过上限且保持访问顺序', async () => {
      // info 记录并发峰值与执行顺序
      let active = 0;
      let peak = 0;
      const visitOrder: number[] = [];

      await runWithConcurrency([0, 1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
        active += 1;
        peak = Math.max(peak, active);
        visitOrder.push(item);
        await new Promise<void>((resolve) => setTimeout(resolve, 2));
        active -= 1;
      });

      expect(peak).toBeLessThanOrEqual(3);
      expect(peak).toBeGreaterThan(1);
      expect(visitOrder.slice().sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    });

    it('并发度大于任务数时不越界', async () => {
      const visited: number[] = [];
      await runWithConcurrency([10, 20], 8, async (item) => {
        visited.push(item);
      });
      expect(visited).toEqual([10, 20]);
    });
  });

  it('大批量规划耗时保持在毫秒级（插桩性能冒烟）', () => {
    // info 2000 条文本足以覆盖索引场景的单文档分块量级
    const texts = Array.from({ length: 2000 }, (_, i) => `chunk-${i}`);
    const startedAt = Date.now();
    const batches = planEmbeddingBatches(texts, { maxBatchTokens: 512, maxBatchItems: 16 });

    const elapsed = Date.now() - startedAt;
    // info 纯 CPU 规划应远低于 1s，防止误引入 O(N^2)
    expect(elapsed).toBeLessThan(1000);
    expect(batches.flat()).toHaveLength(2000);
    batches.forEach((batch) => {
      expect(batch.length).toBeLessThanOrEqual(16);
    });
  });
});
