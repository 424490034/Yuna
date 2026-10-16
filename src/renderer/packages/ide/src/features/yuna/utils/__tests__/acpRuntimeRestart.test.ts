// info acpRuntimeRestart 测试：回合中禁止、空闲允许

import { evaluateRuntimeRestart } from '../acpRuntimeRestart';

describe('evaluateRuntimeRestart', () => {
  it('回合进行中禁止重启并给出原因', () => {
    expect(evaluateRuntimeRestart({ turnActive: true })).toEqual({ allowed: false, reason: 'turn_active' });
  });

  it('空闲允许重启', () => {
    expect(evaluateRuntimeRestart({ turnActive: false })).toEqual({ allowed: true });
  });
});
