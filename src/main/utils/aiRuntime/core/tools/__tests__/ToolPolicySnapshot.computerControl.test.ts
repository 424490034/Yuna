/**
 * @jest-environment node
 */
// info 工具策略用例：computer.control 独立审批键可控制桌面输入，默认逐次审批

import { ToolPolicySnapshot } from '../ToolPolicySnapshot';

describe('ToolPolicySnapshot 电脑控制审批键', () => {
  it('无规则时桌面输入默认要求审批', () => {
    const snapshot = new ToolPolicySnapshot([], 'default');
    expect(snapshot.resolve('desktopControl').approval).toBe('prompt');
  });

  it('computer.control 规则直接生效（独立审批键）', () => {
    const snapshot = new ToolPolicySnapshot(
      [{ toolName: 'computer.control', approval: 'auto' }],
      'default',
    );
    expect(snapshot.resolve('desktopControl').approval).toBe('auto');
  });

  it('computer.control 的 auto 规则不会放宽其他写类工具', () => {
    const snapshot = new ToolPolicySnapshot(
      [{ toolName: 'computer.control', approval: 'auto' }],
      'default',
    );
    expect(snapshot.resolve('writeFile').approval).toBe('prompt');
    expect(snapshot.resolve('readFile').approval).toBe('auto');
  });

  it('plan 模式仍保留审批（只读模式由执行层拒绝输入）', () => {
    const snapshot = new ToolPolicySnapshot([], 'plan');
    expect(snapshot.resolve('desktopControl').approval).toBe('prompt');
  });

  it('线上 computer 默认同样需要逐次审批', () => {
    const snapshot = new ToolPolicySnapshot([], 'default');
    expect(snapshot.resolve('computer').approval).toBe('prompt');
  });

  it('computer.control 规则同时作用于线上 computer', () => {
    const auto = new ToolPolicySnapshot(
      [{ toolName: 'computer.control', approval: 'auto' }],
      'default',
    );
    expect(auto.resolve('computer').approval).toBe('auto');
  });
});
