/**
 * magicModelSelectionCore 测试 — 显式模型优先、smol 回退、空选择
 */
import { resolveMagicModelSelection } from '../magicModelSelectionCore';

describe('resolveMagicModelSelection', () => {
  it('`edit.magic.model` 显式配置优先', () => {
    expect(resolveMagicModelSelection({ magicModel: 'provider/explicit', smolRole: 'provider/smol' })).toEqual({
      modelId: 'provider/explicit',
      explicit: true,
    });
  });

  it('未配置显式模型时回退 smol 角色', () => {
    expect(resolveMagicModelSelection({ magicModel: '  ', smolRole: 'provider/smol' })).toEqual({
      modelId: 'provider/smol',
      explicit: false,
    });
  });

  it('两者均未配置时返回空选择', () => {
    expect(resolveMagicModelSelection({})).toEqual({ explicit: false });
    expect(resolveMagicModelSelection({ magicModel: 1, smolRole: null })).toEqual({ explicit: false });
  });
});
