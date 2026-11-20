/**
 * tokenizerWarmupCore 测试：预热目标解析与预热调用行为
 */
import { countTokensSync } from '../tokenizerFacade';
import {
  resolveTokenizerWarmupTarget,
  warmupTokenizerTable,
  type TokenizerWarmupSnapshot,
} from '../tokenizerWarmupCore';

// info 门面计数走真实路由（本地表缺失时自动降级近似层），预热调用不抛错即为通过
jest.mock('../tokenizerFacade', () => ({
  countTokensSync: jest.fn(() => ({ tokens: 6, level: 'local-hf-exact', exact: true, source: 'test' })),
}));

/** 构造设置快照入参 */
function snapshotWith(defaultModel?: string): TokenizerWarmupSnapshot {
  return { defaultModel };
}

describe('resolveTokenizerWarmupTarget', () => {
  it('默认模型存在时返回预热目标', () => {
    expect(resolveTokenizerWarmupTarget(snapshotWith('ocm-custom-x-glm-5.3-flash'))).toEqual({
      modelId: 'ocm-custom-x-glm-5.3-flash',
    });
  });

  it('默认模型为空白时返回 null', () => {
    expect(resolveTokenizerWarmupTarget(snapshotWith('   '))).toBeNull();
  });

  it('快照缺省 defaultModel 时返回 null', () => {
    expect(resolveTokenizerWarmupTarget(snapshotWith())).toBeNull();
  });

  it('快照为 null/undefined 时返回 null', () => {
    expect(resolveTokenizerWarmupTarget(null)).toBeNull();
    expect(resolveTokenizerWarmupTarget(undefined)).toBeNull();
  });
});

describe('warmupTokenizerTable', () => {
  beforeEach(() => {
    (countTokensSync as jest.Mock).mockClear();
  });

  it('以目标模型与短文本调用同步计数触发词表加载', () => {
    warmupTokenizerTable({ modelId: 'm-1' });
    expect(countTokensSync).toHaveBeenCalledTimes(1);
    expect(countTokensSync).toHaveBeenCalledWith(expect.objectContaining({ modelId: 'm-1' }));
  });
});
