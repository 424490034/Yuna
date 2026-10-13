// info toolDefinitionStabilityCore 单测：工具名确定性排序（护前缀缓存）
import { stableToolOrder } from '../toolDefinitionStabilityCore';

describe('stableToolOrder', () => {
  it('按字典序排序，与插入顺序无关', () => {
    expect(stableToolOrder(['write', 'read', 'bash'])).toEqual(['bash', 'read', 'write']);
    expect(stableToolOrder(['bash', 'read', 'write'])).toEqual(['bash', 'read', 'write']);
  });

  it('相同集合不同插入顺序产出相同结果（字节稳定）', () => {
    const a = stableToolOrder(['glob', 'grep', 'read', 'write']);
    const b = stableToolOrder(['write', 'read', 'grep', 'glob']);
    expect(a).toEqual(b);
  });

  it('空集合返回空数组', () => {
    expect(stableToolOrder([])).toEqual([]);
  });
});
