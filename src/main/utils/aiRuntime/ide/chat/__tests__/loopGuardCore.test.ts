/**
 * loopGuardCore 测试 — 轮末循环护栏（流 stall / 思考重复）。
 */
import {
  STALL_CHAIN_MAX,
  THINKING_LOOP_REDIRECT_MAX,
  THINKING_LOOP_REDIRECT_NUDGE,
  evaluateLoopGuard,
  shouldRedirectThinkingLoop,
} from '../loopGuardCore';

describe('loopGuardCore 循环护栏', () => {
  it('无 stall 时不阻断续跑', () => {
    expect(evaluateLoopGuard({ stallCount: 0, thinkingLoopDetected: false }).terminateContinuation).toBe(
      false,
    );
  });

  it('单次 stall 不阻断续跑', () => {
    expect(
      evaluateLoopGuard({ stallCount: 1, thinkingLoopDetected: false }).terminateContinuation,
    ).toBe(false);
  });

  it('连续 stall 达上限时阻断续跑', () => {
    const decision = evaluateLoopGuard({ stallCount: STALL_CHAIN_MAX, thinkingLoopDetected: false });
    expect(decision.terminateContinuation).toBe(true);
    expect(decision.noticeKey).toBe('stall-limit');
  });

  it('stall 超过上限同样阻断', () => {
    expect(
      evaluateLoopGuard({ stallCount: STALL_CHAIN_MAX + 3, thinkingLoopDetected: false })
        .terminateContinuation,
    ).toBe(true);
  });

  it('思考重复命中时阻断续跑', () => {
    const decision = evaluateLoopGuard({ stallCount: 0, thinkingLoopDetected: true });
    expect(decision.terminateContinuation).toBe(true);
    expect(decision.noticeKey).toBe('thinking-loop');
  });

  it('stall 与思考重复同时命中时优先报告思考重复', () => {
    expect(
      evaluateLoopGuard({ stallCount: 5, thinkingLoopDetected: true }).noticeKey,
    ).toBe('thinking-loop');
  });

  it('stall 上限常量为 2', () => {
    expect(STALL_CHAIN_MAX).toBe(2);
  });
});

describe('loopGuardCore 思考循环纠偏重定向', () => {
  it('命中且未达上限时返回 true（允许注入自愈提示）', () => {
    expect(shouldRedirectThinkingLoop(true, 0)).toBe(true);
  });

  it('命中但已达上限时返回 false（转为终止）', () => {
    expect(shouldRedirectThinkingLoop(true, THINKING_LOOP_REDIRECT_MAX)).toBe(false);
  });

  it('未命中时始终返回 false', () => {
    expect(shouldRedirectThinkingLoop(false, 0)).toBe(false);
  });

  it('重定向上限为 1（自愈一次后仍循环即终止）', () => {
    expect(THINKING_LOOP_REDIRECT_MAX).toBe(1);
  });

  it('重定向提示非空且要求换动作', () => {
    expect(THINKING_LOOP_REDIRECT_NUDGE.length).toBeGreaterThan(0);
    expect(THINKING_LOOP_REDIRECT_NUDGE).toContain('工具调用');
  });
});
