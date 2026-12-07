/**
 * pendingActionRegistryCore 单测 —— 覆盖登记/覆盖/移除/清空/查询与 id 构造。
 */

import {
  buildStagedActionId,
  PendingActionRegistry,
  type StagedAction,
} from '../pendingActionRegistryCore';

/** 构造指定 id 的测试暂存动作 */
const makeAction = (id: string, label = `label-${id}`): StagedAction => ({
  id,
  label,
  sourceToolName: 'stage_edit',
  onInvoked: () => undefined,
});

describe('PendingActionRegistry 暂存动作注册表', () => {
  it('登记后 peekHead 返回最近登记项（LIFO）', () => {
    const registry = new PendingActionRegistry();
    registry.register(makeAction('a'));
    registry.register(makeAction('b'));
    registry.register(makeAction('c'));

    expect(registry.peekHead()?.id).toBe('c');
  });

  it('同 id 覆盖且刷新为最新队首，数量不变', () => {
    const registry = new PendingActionRegistry();
    registry.register(makeAction('a', 'old-a'));
    registry.register(makeAction('b'));
    registry.register(makeAction('a', 'new-a'));

    expect(registry.size()).toBe(2);
    expect(registry.peekHead()?.label).toBe('new-a');
  });

  it('remove 移除指定动作后队首回退到上一条', () => {
    const registry = new PendingActionRegistry();
    registry.register(makeAction('a'));
    registry.register(makeAction('b'));
    registry.register(makeAction('c'));

    registry.remove('c');

    expect(registry.size()).toBe(2);
    expect(registry.peekHead()?.id).toBe('b');
  });

  it('remove 不存在的 id 不抛错也不改变状态', () => {
    const registry = new PendingActionRegistry();
    registry.register(makeAction('a'));

    registry.remove('missing');

    expect(registry.size()).toBe(1);
    expect(registry.peekHead()?.id).toBe('a');
  });

  it('clear 清空全部动作', () => {
    const registry = new PendingActionRegistry();
    registry.register(makeAction('a'));
    registry.register(makeAction('b'));

    registry.clear();

    expect(registry.size()).toBe(0);
    expect(registry.has()).toBe(false);
    expect(registry.peekHead()).toBeUndefined();
  });

  it('has/size 随登记与移除同步变化', () => {
    const registry = new PendingActionRegistry();
    expect(registry.has()).toBe(false);
    expect(registry.size()).toBe(0);

    registry.register(makeAction('a'));
    expect(registry.has()).toBe(true);
    expect(registry.size()).toBe(1);

    registry.register(makeAction('b'));
    expect(registry.size()).toBe(2);

    registry.remove('a');
    expect(registry.size()).toBe(1);
    expect(registry.has()).toBe(true);
  });

  it('多个不同 id 保持登记顺序，队首为最后一个', () => {
    const registry = new PendingActionRegistry();
    registry.register(makeAction('first'));
    registry.register(makeAction('second'));
    registry.register(makeAction('third'));

    expect(registry.peekHead()?.id).toBe('third');

    registry.remove('third');
    expect(registry.peekHead()?.id).toBe('second');

    registry.remove('second');
    expect(registry.peekHead()?.id).toBe('first');
  });

  it('buildStagedActionId 生成固定格式 id', () => {
    expect(buildStagedActionId('stage_edit', 7)).toBe('pending-action:stage_edit:7');
    expect(buildStagedActionId('stage_write', 0)).toBe('pending-action:stage_write:0');
  });
});
