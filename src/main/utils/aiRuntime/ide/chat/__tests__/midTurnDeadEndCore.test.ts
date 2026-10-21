/**
 * midTurnDeadEndCore 测试 — 轮内裁剪死路处置决策。
 *
 * 覆盖：未死路直接用、强制降级成功改用降级结果、降级仍死路则终止本轮。
 */
import { resolveMidTurnDeadEndAction } from '../midTurnDeadEndCore';

describe('midTurnDeadEndCore 轮内死路处置', () => {
  it('未死路时直接采用轮内裁剪结果', () => {
    expect(
      resolveMidTurnDeadEndAction({ deadEnd: false, forcedAvailable: false, forcedDeadEnd: false }),
    ).toBe('use-trimmed');
  });

  it('强制降级可用且未死路时改用降级结果', () => {
    expect(
      resolveMidTurnDeadEndAction({ deadEnd: true, forcedAvailable: true, forcedDeadEnd: false }),
    ).toBe('use-forced');
  });

  it('强制降级仍死路时进入死路停驻（不中止本轮）', () => {
    expect(
      resolveMidTurnDeadEndAction({ deadEnd: true, forcedAvailable: true, forcedDeadEnd: true }),
    ).toBe('dead-end-parked');
  });

  it('强制降级不可用时进入死路停驻', () => {
    expect(
      resolveMidTurnDeadEndAction({ deadEnd: true, forcedAvailable: false, forcedDeadEnd: false }),
    ).toBe('dead-end-parked');
  });

  it('未死路但强制降级可用时仍以轮内裁剪为准', () => {
    expect(
      resolveMidTurnDeadEndAction({ deadEnd: false, forcedAvailable: true, forcedDeadEnd: false }),
    ).toBe('use-trimmed');
  });

  it('未死路但强制降级死路时仍以轮内裁剪为准', () => {
    expect(
      resolveMidTurnDeadEndAction({ deadEnd: false, forcedAvailable: true, forcedDeadEnd: true }),
    ).toBe('use-trimmed');
  });
});
