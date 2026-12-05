/**
 * @jest-environment node
 */
// info 钩子失败策略执行门测试：fail-open 放行、fail-safe 阻断、熔断与恢复窗口
import { HookFailureGate } from '../hookFailureGateCore';

describe('HookFailureGate', () => {
  it('fail-open 时错误只记录不阻断', () => {
    const gate = new HookFailureGate({ failurePolicy: 'fail-open' });
    const outcome = gate.afterPreTool([{ name: 'guard', message: 'boom', kind: 'error' }]);
    expect(outcome.blocked).toBe(false);
    expect(gate.isOpen()).toBe(false);
  });

  it('fail-safe 时异常阻断并保留钩子名与类型', () => {
    const gate = new HookFailureGate({ failurePolicy: 'fail-safe' });
    const outcome = gate.afterPreTool([{ name: 'guard', message: 'boom', kind: 'error' }]);
    expect(outcome.blocked).toBe(true);
    expect(outcome.reason).toContain('guard');
    expect(outcome.reason).toContain('异常');
  });

  it('fail-safe 时超时原因标注超时', () => {
    const gate = new HookFailureGate({ failurePolicy: 'fail-safe' });
    const outcome = gate.afterPreTool([
      { name: 'guard', message: '执行超时（10ms）', kind: 'timeout' },
    ]);
    expect(outcome.blocked).toBe(true);
    expect(outcome.reason).toContain('超时');
  });

  it('fail-safe 成功时放行并复位连续失败', () => {
    const gate = new HookFailureGate({ failurePolicy: 'fail-safe', failureThreshold: 1 });
    gate.afterPreTool([{ name: 'guard', message: 'boom', kind: 'error' }]);
    expect(gate.isOpen()).toBe(true);
    expect(gate.afterPreTool([]).blocked).toBe(false);
    expect(gate.isOpen()).toBe(false);
    expect(gate.getConsecutiveFailures()).toBe(0);
  });

  it('连续失败达到阈值后冷却，恢复窗口结束后允许重试', () => {
    let now = 0;
    const gate = new HookFailureGate({
      failurePolicy: 'fail-safe',
      failureThreshold: 2,
      recoveryMs: 1000,
      now: () => now,
    });
    expect(gate.beforePreTool().skip).toBe(false);
    gate.afterPreTool([{ name: 'guard', message: 'boom', kind: 'error' }]);
    const triggered = gate.afterPreTool([{ name: 'guard', message: 'boom', kind: 'error' }]);
    expect(triggered.blocked).toBe(true);
    expect(triggered.reason).toContain('熔断');
    expect(gate.isOpen()).toBe(true);

    now = 100;
    const cooling = gate.beforePreTool();
    expect(cooling.skip).toBe(true);
    expect(cooling.note).toContain('熔断');

    now = 1100;
    expect(gate.beforePreTool().skip).toBe(false);
  });
});
