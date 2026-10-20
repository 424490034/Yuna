// info 电脑操作动作分档策略测试：只读放行 / 执行需审批的分档边界

import { isReadOnlyComputerAction, isReadOnlyComputerChain } from '../computerActionPolicy';

describe('isReadOnlyComputerAction', () => {
  it('能力探测判定为只读', () => {
    expect(isReadOnlyComputerAction({ action: 'capabilities' })).toBe(true);
  });

  it('关闭会话判定为执行类', () => {
    expect(isReadOnlyComputerAction({ action: 'close' })).toBe(false);
  });

  it('未知动作按执行类处理', () => {
    expect(isReadOnlyComputerAction({ action: 'mystery' })).toBe(false);
    expect(isReadOnlyComputerAction(undefined)).toBe(false);
    expect(isReadOnlyComputerAction(null)).toBe(false);
    expect(isReadOnlyComputerAction([{ action: 'capabilities' }])).toBe(false);
  });

  it('只读方法链放行（截屏 / 枚举 / 无障碍）', () => {
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'screenshot', args: [] }],
      }),
    ).toBe(true);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'windows', args: [] }],
      }),
    ).toBe(true);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'window', args: [3] }, { method: 'ax', args: [] }],
      }),
    ).toBe(true);
  });

  it('输入类方法链需审批', () => {
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'click', args: [10, 20] }],
      }),
    ).toBe(false);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'window', args: [3] }, { method: 'type', args: ['hi'] }],
      }),
    ).toBe(false);
  });

  it('剪贴板写入需审批、读取放行', () => {
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'clipboard.write', args: ['x'] }],
      }),
    ).toBe(false);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'clipboard.read', args: [] }],
      }),
    ).toBe(true);
  });

  it('显式只读的 run 放行，其余 run 需审批', () => {
    expect(isReadOnlyComputerAction({ action: 'run', read_only: true })).toBe(true);
    expect(isReadOnlyComputerAction({ action: 'run' })).toBe(false);
  });
});

describe('isReadOnlyComputerChain', () => {
  it('空链与越界链按执行类处理', () => {
    expect(isReadOnlyComputerChain([])).toBe(false);
    expect(
      isReadOnlyComputerChain([
        { method: 'window', args: [1] },
        { method: 'ax', args: [] },
        { method: 'value', args: [] },
      ]),
    ).toBe(false);
  });

  it('未知方法按执行类处理', () => {
    expect(isReadOnlyComputerChain([{ method: 'mystery', args: [] }])).toBe(false);
    expect(isReadOnlyComputerChain([{ args: [] }])).toBe(false);
    expect(isReadOnlyComputerChain(['screenshot'])).toBe(false);
  });

  it('非句柄根方法不支持句柄跳转', () => {
    expect(
      isReadOnlyComputerChain([
        { method: 'screenshot', args: [] },
        { method: 'ax', args: [] },
      ]),
    ).toBe(false);
  });

  it('句柄方法未知时按执行类处理', () => {
    expect(
      isReadOnlyComputerChain([
        { method: 'window', args: [1] },
        { method: 'mystery', args: [] },
      ]),
    ).toBe(false);
  });
});
