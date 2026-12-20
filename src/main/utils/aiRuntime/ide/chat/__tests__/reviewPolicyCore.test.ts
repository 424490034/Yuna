/**
 * reviewPolicyCore 单测 — 策略归一、轮次调度、严重级门槛
 */

import {
  DEFAULT_REVIEW_POLICY,
  createReviewState,
  decrementImmuneTurns,
  hasWriteToolCalls,
  maxReviewSeverity,
  normalizeReviewPolicy,
  normalizeReviewSeverity,
  normalizeReviewSyncBacklog,
  planReviewAtBoundary,
  shouldContinueAfterReview,
  shouldScheduleReview,
  type ReviewPolicy,
} from '../reviewPolicyCore';

/** 构造测试策略（覆盖默认值） */
function policy(partial: Partial<ReviewPolicy>): ReviewPolicy {
  return { ...DEFAULT_REVIEW_POLICY, enabled: true, ...partial };
}

describe('normalizeReviewPolicy', () => {
  it('空输入回落默认策略', () => {
    expect(normalizeReviewPolicy(undefined)).toEqual(DEFAULT_REVIEW_POLICY);
    expect(normalizeReviewPolicy(null)).toEqual(DEFAULT_REVIEW_POLICY);
  });

  it('合法字段被采纳', () => {
    const result = normalizeReviewPolicy({
      enabled: true,
      reviewMode: 'agent-end',
      reviewInterval: 3,
      syncBacklog: 'strict',
      immuneTurns: 0,
      continueSeverity: 'blocker',
      maxNotesPerUpdate: 2,
      writeOnly: false,
    });
    expect(result).toEqual({
      enabled: true,
      reviewMode: 'agent-end',
      reviewInterval: 3,
      syncBacklog: 'strict',
      immuneTurns: 0,
      continueSeverity: 'blocker',
      maxNotesPerUpdate: 2,
      writeOnly: false,
    });
  });

  it('非法字段回落默认值', () => {
    const result = normalizeReviewPolicy({
      enabled: 'yes',
      reviewMode: 'always',
      reviewInterval: -1,
      syncBacklog: 2,
      immuneTurns: -2,
      continueSeverity: 'fatal',
      maxNotesPerUpdate: 0,
    });
    expect(result.enabled).toBe(false);
    expect(result.reviewMode).toBe('turn');
    expect(result.reviewInterval).toBe(1);
    expect(result.syncBacklog).toBe('off');
    expect(result.immuneTurns).toBe(3);
    expect(result.continueSeverity).toBe('concern');
    expect(result.maxNotesPerUpdate).toBe(4);
  });

  it('同步策略白名单', () => {
    expect(normalizeReviewSyncBacklog(1)).toBe(1);
    expect(normalizeReviewSyncBacklog(3)).toBe(3);
    expect(normalizeReviewSyncBacklog(5)).toBe(5);
    expect(normalizeReviewSyncBacklog('strict')).toBe('strict');
    expect(normalizeReviewSyncBacklog(4)).toBe('off');
  });

  it('严重级守卫', () => {
    expect(normalizeReviewSeverity('nit')).toBe('nit');
    expect(normalizeReviewSeverity('blocker')).toBe('blocker');
    expect(normalizeReviewSeverity('other')).toBe('concern');
  });
});

describe('shouldScheduleReview', () => {
  it('策略关闭时不审', () => {
    const result = shouldScheduleReview({
      policy: policy({ enabled: false }),
      eligibleUpdates: 0,
      willContinue: false,
      hadWrites: true,
    });
    expect(result).toEqual({ eligible: false, scheduled: false, eligibleUpdates: 0 });
  });

  it('写入门控：无写入不审', () => {
    const result = shouldScheduleReview({
      policy: policy({ writeOnly: true }),
      eligibleUpdates: 0,
      willContinue: false,
      hadWrites: false,
    });
    expect(result.eligible).toBe(false);
    expect(result.scheduled).toBe(false);
  });

  it('写入门控关闭时无写入也审', () => {
    const result = shouldScheduleReview({
      policy: policy({ writeOnly: false }),
      eligibleUpdates: 0,
      willContinue: false,
      hadWrites: false,
    });
    expect(result.eligible).toBe(true);
    expect(result.scheduled).toBe(true);
    expect(result.eligibleUpdates).toBe(1);
  });

  it('按 interval 取模调度', () => {
    const p = policy({ reviewInterval: 2 });
    const first = shouldScheduleReview({ policy: p, eligibleUpdates: 0, willContinue: false, hadWrites: true });
    expect(first.scheduled).toBe(false);
    expect(first.eligibleUpdates).toBe(1);
    const second = shouldScheduleReview({ policy: p, eligibleUpdates: first.eligibleUpdates, willContinue: false, hadWrites: true });
    expect(second.scheduled).toBe(true);
    expect(second.eligibleUpdates).toBe(2);
  });

  it('agent-end 在主轮继续时跳过', () => {
    const result = shouldScheduleReview({
      policy: policy({ reviewMode: 'agent-end' }),
      eligibleUpdates: 0,
      willContinue: true,
      hadWrites: true,
    });
    expect(result.eligible).toBe(false);
    expect(result.scheduled).toBe(false);
  });

  it('续跑轮不审', () => {
    const result = shouldScheduleReview({
      policy: policy({}),
      eligibleUpdates: 0,
      willContinue: false,
      hadWrites: true,
      isContinuation: true,
    });
    expect(result.scheduled).toBe(false);
    expect(result.eligibleUpdates).toBe(0);
  });
});

describe('planReviewAtBoundary', () => {
  it('欠账在续跑终态边界越间隔仍调度，且不推进节奏', () => {
    const state = { ...createReviewState(), reviewOwed: true };
    const result = planReviewAtBoundary(state, {
      policy: policy({ reviewInterval: 5 }),
      willContinue: false,
      hadWrites: false,
      isContinuation: true,
      terminalBoundary: true,
    });
    expect(result.scheduled).toBe(true);
    expect(result.eligible).toBe(false);
    expect(result.state.reviewOwed).toBe(false);
    expect(result.state.eligibleUpdates).toBe(0);
  });

  it('非终态边界不兑现欠账，欠账保留', () => {
    const state = { ...createReviewState(), reviewOwed: true };
    const result = planReviewAtBoundary(state, {
      policy: policy({ reviewInterval: 1 }),
      willContinue: false,
      hadWrites: true,
      isContinuation: true,
      terminalBoundary: false,
    });
    expect(result.scheduled).toBe(false);
    expect(result.state.reviewOwed).toBe(true);
  });

  it('无欠账时沿用常规节奏', () => {
    const result = planReviewAtBoundary(createReviewState(), {
      policy: policy({ reviewInterval: 2 }),
      willContinue: false,
      hadWrites: true,
      isContinuation: false,
      terminalBoundary: true,
    });
    expect(result.scheduled).toBe(false);
    expect(result.state.eligibleUpdates).toBe(1);
  });
});

describe('严重级门槛', () => {
  it('取最高严重级', () => {
    expect(maxReviewSeverity([])).toBeNull();
    expect(maxReviewSeverity([{ severity: 'nit' }, { severity: 'blocker' }, { severity: 'concern' }])).toBe('blocker');
  });

  it('blocker 恒定续跑，其余受免疫轮数约束', () => {
    expect(
      shouldContinueAfterReview({ notes: [{ severity: 'blocker' }], continueSeverity: 'blocker', immuneTurnsRemaining: 3 }),
    ).toBe(true);
    expect(
      shouldContinueAfterReview({ notes: [{ severity: 'concern' }], continueSeverity: 'concern', immuneTurnsRemaining: 1 }),
    ).toBe(false);
    expect(
      shouldContinueAfterReview({ notes: [{ severity: 'concern' }], continueSeverity: 'concern', immuneTurnsRemaining: 0 }),
    ).toBe(true);
    expect(
      shouldContinueAfterReview({ notes: [{ severity: 'nit' }], continueSeverity: 'concern', immuneTurnsRemaining: 0 }),
    ).toBe(false);
  });

  it('免疫轮数递减下限为 0', () => {
    expect(decrementImmuneTurns(3)).toBe(2);
    expect(decrementImmuneTurns(0)).toBe(0);
  });
});

describe('hasWriteToolCalls', () => {
  it('识别原生与回退写类工具', () => {
    expect(hasWriteToolCalls([{ toolName: 'read_file' }])).toBe(false);
    expect(hasWriteToolCalls([{ toolName: 'write' }])).toBe(true);
    expect(hasWriteToolCalls([{ toolName: 'edit_file' }])).toBe(true);
    expect(hasWriteToolCalls([{ toolName: ' AST_EDIT ' }])).toBe(true);
    expect(hasWriteToolCalls([{ toolName: ' openclawApplyPatch ' }])).toBe(true);
    expect(hasWriteToolCalls([])).toBe(false);
  });
});
