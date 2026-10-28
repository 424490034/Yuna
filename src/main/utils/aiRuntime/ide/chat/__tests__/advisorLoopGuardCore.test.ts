/**
 * advisorLoopGuardCore 测试：连续全重复旁注达阈值挂起；新指纹恢复；保持期自动解除。
 */
import {
  ADVISOR_LOOP_SUSPEND_HOLD_MS,
  ADVISOR_LOOP_SUSPEND_THRESHOLD,
  isAdvisorSuspended,
  recordAdvisorLoopOutcome,
  resetAdvisorLoopGuard,
} from '../advisorLoopGuardCore';

/** 全重复轮结果（无新指纹、有重复指纹） */
const duplicatedRound = { produced: 0, duplicated: 2 };

/** 含新指纹轮结果 */
const freshRound = { produced: 2, duplicated: 0 };

describe('recordAdvisorLoopOutcome', () => {
  beforeEach(() => {
    resetAdvisorLoopGuard('t-loop');
  });

  it('未达阈值不挂起', () => {
    for (let i = 0; i < ADVISOR_LOOP_SUSPEND_THRESHOLD - 1; i += 1) {
      const verdict = recordAdvisorLoopOutcome('t-loop', duplicatedRound);
      expect(verdict.suspended).toBe(false);
      expect(verdict.justSuspended).toBe(false);
    }
    expect(isAdvisorSuspended('t-loop')).toBe(false);
  });

  it('连续全重复达阈值挂起', () => {
    let verdict = recordAdvisorLoopOutcome('t-loop', duplicatedRound);
    for (let i = 1; i < ADVISOR_LOOP_SUSPEND_THRESHOLD; i += 1) {
      verdict = recordAdvisorLoopOutcome('t-loop', duplicatedRound);
    }
    expect(verdict.justSuspended).toBe(true);
    expect(verdict.suspended).toBe(true);
    expect(isAdvisorSuspended('t-loop')).toBe(true);
  });

  it('新指纹恢复挂起状态', () => {
    for (let i = 0; i < ADVISOR_LOOP_SUSPEND_THRESHOLD; i += 1) {
      recordAdvisorLoopOutcome('t-loop', duplicatedRound);
    }
    expect(isAdvisorSuspended('t-loop')).toBe(true);
    const verdict = recordAdvisorLoopOutcome('t-loop', freshRound);
    expect(verdict.suspended).toBe(false);
    expect(isAdvisorSuspended('t-loop')).toBe(false);
  });

  it('空轮（无产出无重复）不累计', () => {
    for (let i = 0; i < ADVISOR_LOOP_SUSPEND_THRESHOLD + 2; i += 1) {
      recordAdvisorLoopOutcome('t-loop', { produced: 0, duplicated: 0 });
    }
    expect(isAdvisorSuspended('t-loop')).toBe(false);
  });

  it('恢复后重新计数', () => {
    for (let i = 0; i < ADVISOR_LOOP_SUSPEND_THRESHOLD - 1; i += 1) {
      recordAdvisorLoopOutcome('t-loop', duplicatedRound);
    }
    recordAdvisorLoopOutcome('t-loop', freshRound);
    for (let i = 0; i < ADVISOR_LOOP_SUSPEND_THRESHOLD - 1; i += 1) {
      recordAdvisorLoopOutcome('t-loop', duplicatedRound);
    }
    expect(isAdvisorSuspended('t-loop')).toBe(false);
  });

  it('保持期内挂起、超过保持期自动解除', () => {
    const now = 1_000_000;
    for (let i = 0; i < ADVISOR_LOOP_SUSPEND_THRESHOLD; i += 1) {
      recordAdvisorLoopOutcome('t-loop', duplicatedRound, now);
    }
    expect(isAdvisorSuspended('t-loop', now)).toBe(true);
    expect(isAdvisorSuspended('t-loop', now + ADVISOR_LOOP_SUSPEND_HOLD_MS - 1)).toBe(true);
    expect(isAdvisorSuspended('t-loop', now + ADVISOR_LOOP_SUSPEND_HOLD_MS)).toBe(false);
  });

  it('reset 清理状态', () => {
    for (let i = 0; i < ADVISOR_LOOP_SUSPEND_THRESHOLD; i += 1) {
      recordAdvisorLoopOutcome('t-loop', duplicatedRound);
    }
    expect(isAdvisorSuspended('t-loop')).toBe(true);
    resetAdvisorLoopGuard('t-loop');
    expect(isAdvisorSuspended('t-loop')).toBe(false);
  });

  it('线程间状态隔离', () => {
    resetAdvisorLoopGuard('t-a');
    resetAdvisorLoopGuard('t-b');
    for (let i = 0; i < ADVISOR_LOOP_SUSPEND_THRESHOLD; i += 1) {
      recordAdvisorLoopOutcome('t-a', duplicatedRound);
    }
    expect(isAdvisorSuspended('t-a')).toBe(true);
    expect(isAdvisorSuspended('t-b')).toBe(false);
  });
});
