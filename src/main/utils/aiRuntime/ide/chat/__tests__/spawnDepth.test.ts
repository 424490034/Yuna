/** 派生深度计算 */
import { nextSpawnDepth } from '../spawnDepthCore';

describe('子代理派生深度', () => {
  it('主轮派生为 1，嵌套逐级递增', () => {
    expect(nextSpawnDepth(0)).toBe(1);
    expect(nextSpawnDepth(1)).toBe(2);
  });

  it('非法父深度回退 0 再递增', () => {
    expect(nextSpawnDepth(undefined)).toBe(1);
    expect(nextSpawnDepth(-3)).toBe(1);
  });
});
