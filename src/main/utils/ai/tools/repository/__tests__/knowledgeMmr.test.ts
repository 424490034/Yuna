/**
 * 知识库 MMR 多样性重排单测（覆盖边界与不变量：观测行为而非实现细节）
 */
import {
  mmrRerank,
  jaccardSimilarity,
  DEFAULT_MMR_LAMBDA,
} from '../knowledgeMmr';

describe('jaccardSimilarity', () => {
  it('完全相同文本相似度为 1', () => {
    expect(jaccardSimilarity('alpha beta gamma', 'alpha beta gamma')).toBeCloseTo(1, 6);
  });

  it('无交集文本相似度为 0', () => {
    expect(jaccardSimilarity('alpha beta', 'gamma delta')).toBe(0);
  });

  it('大小写与标点差异不影响相似度', () => {
    expect(jaccardSimilarity('Alpha, beta!', 'alpha beta')).toBeCloseTo(1, 6);
  });

  it('任一侧为空串时按 0 处理（视为无冗余而非抛错）', () => {
    expect(jaccardSimilarity('', 'alpha')).toBe(0);
    expect(jaccardSimilarity('alpha', '')).toBe(0);
  });
});

describe('mmrRerank', () => {
  it('候选为空或 topK 非正时返回空数组', () => {
    expect(mmrRerank([], 5)).toEqual([]);
    expect(mmrRerank([{ content: 'a', score: 1 }], 0)).toEqual([]);
    expect(mmrRerank([{ content: 'a', score: 1 }], -3)).toEqual([]);
  });

  it('单候选原样返回（不改变顺序）', () => {
    const only = { content: 'solo', score: 0.4 };
    expect(mmrRerank([only], 5)).toEqual([only]);
  });

  it('候选数不超过 topK 时全部返回且不重复', () => {
    const candidates = [
      { content: 'alpha beta', score: 0.9 },
      { content: 'gamma delta', score: 0.5 },
    ];
    const out = mmrRerank(candidates, 5);
    expect(out).toHaveLength(2);
    expect(new Set(out).size).toBe(2);
  });

  it('高 λ 时退化为按相关性降序（首位仍是最高分）', () => {
    const candidates = [
      { content: 'alpha beta', score: 0.2 },
      { content: 'gamma delta', score: 0.9 },
    ];
    const out = mmrRerank(candidates, 2, 1);
    expect(out[0]).toBe(candidates[1]);
  });

  it('低 λ 时打破同内容霸榜（相同文本只保留最高分那条）', () => {
    const candidates = [
      { content: 'same duplicated chunk', score: 0.9 },
      { content: 'same duplicated chunk', score: 0.85 },
      { content: 'totally different topic here', score: 0.4 },
    ];
    const out = mmrRerank(candidates, 2, 0);
    expect(out).toHaveLength(2);
    // info λ=0 时纯按多样性挑：两条重复内容只应留一条，另一条必须来自不同文本
    expect(out[0]).toBe(candidates[0]);
    expect(out[1]).toBe(candidates[2]);
  });

  it('默认 λ 下仍优先保留高相关项（多样性不喧宾夺主）', () => {
    const candidates = [
      { content: 'deployment guide production rollout', score: 0.95 },
      { content: 'deployment guide production rollout checklist', score: 0.93 },
      { content: 'unrelated billing invoice totals', score: 0.3 },
    ];
    const out = mmrRerank(candidates, 2);
    expect(out).toHaveLength(2);
    expect(out[0]).toBe(candidates[0]);
  });

  it('全部同分时不再按相关性区分，退化为多样性排序（不抛错且截断生效）', () => {
    const candidates = [
      { content: 'alpha one', score: 0 },
      { content: 'alpha one', score: 0 },
      { content: 'beta two', score: 0 },
    ];
    const out = mmrRerank(candidates, 2);
    expect(out).toHaveLength(2);
    expect(new Set(out).size).toBe(2);
  });

  it('λ 越界被夹到 [0,1]（越界不会翻转多样性项符号）', () => {
    const candidates = [
      { content: 'dup text', score: 0.9 },
      { content: 'dup text', score: 0.9 },
      { content: 'other text entirely', score: 0.1 },
    ];
    const highOut = mmrRerank(candidates, 2, 5);
    const lowOut = mmrRerank(candidates, 2, -5);
    expect(highOut).toHaveLength(2);
    expect(lowOut).toHaveLength(2);
    expect(lowOut[1]).toBe(candidates[2]);
  });

  it('不修改入参（候选数组与元素顺序保持原样）', () => {
    const candidates = [
      { content: 'a a a', score: 0.2 },
      { content: 'b b b', score: 0.8 },
    ];
    const snapshot = [...candidates];
    mmrRerank(candidates, 2);
    expect(candidates).toEqual(snapshot);
  });

  it('默认 λ 为 0.7（供调用方显式覆盖时的基线约定）', () => {
    expect(DEFAULT_MMR_LAMBDA).toBe(0.7);
  });
});