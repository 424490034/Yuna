// 默认主模型自愈决策函数 decidePrimaryReconcileDefault 的单元测试
import { describe, expect, it } from '@jest/globals';
import { decidePrimaryReconcileDefault } from '../provider-runtime-sync';

describe('decidePrimaryReconcileDefault', () => {
  // 用户为 Claude Code 新增了 anthropic custom 账户（ock=custom-custom54），
  // 但 UI 默认账户是 996AI openai（ock=custom-b2c9b1a7）：primary 必须纠正为默认账户
  it('默认账户为 openai 而 primary 为 anthropic 时，纠正为 openai 默认账户', () => {
    const action = decidePrimaryReconcileDefault({
      defaultOck: 'custom-b2c9b1a7',
      currentPrimaryKey: 'custom-custom54',
      isCurrentPrimaryOwned: true,
    });
    expect(action.type).toBe('declared-default');
    if (action.type === 'declared-default') {
      expect(action.providerId).toBe('custom-b2c9b1a7');
    }
  });

  // primary 已指向默认账户：幂等返回，不做任何写入
  it('primary 与默认账户一致时，返回 noop（幂等）', () => {
    const action = decidePrimaryReconcileDefault({
      defaultOck: 'custom-b2c9b1a7',
      currentPrimaryKey: 'custom-b2c9b1a7',
      isCurrentPrimaryOwned: true,
    });
    expect(action.type).toBe('noop');
  });

  // 无默认账户但 primary 指向孤儿 provider（不属于任何 store 账户）：清除悬挂绑定
  it('无默认账户且 primary 为孤儿 provider 时，返回 remove-orphan', () => {
    const action = decidePrimaryReconcileDefault({
      defaultOck: undefined,
      currentPrimaryKey: 'custom-custom54',
      isCurrentPrimaryOwned: false,
    });
    expect(action.type).toBe('remove-orphan');
    if (action.type === 'remove-orphan') {
      expect(action.orphanProviderKey).toBe('custom-custom54');
    }
  });

  // 无默认账户且 primary 归属某账户时，不做任何改动
  it('无默认账户且 primary 归属某账户时，返回 noop', () => {
    const action = decidePrimaryReconcileDefault({
      defaultOck: undefined,
      currentPrimaryKey: 'custom-custom54',
      isCurrentPrimaryOwned: true,
    });
    expect(action.type).toBe('noop');
  });

  // 无默认账户且 primary 为空：无需动作
  it('默认账户与 primary 均缺省时，返回 noop', () => {
    const action = decidePrimaryReconcileDefault({
      defaultOck: undefined,
      currentPrimaryKey: undefined,
      isCurrentPrimaryOwned: true,
    });
    expect(action.type).toBe('noop');
  });
});