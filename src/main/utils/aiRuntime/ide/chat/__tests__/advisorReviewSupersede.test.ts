/**
 * advisorReviewSupersede 单测 — 续跑取代旧评审的状态机与零投递语义。
 *
 * 覆盖：续跑触发中止、取消路径清理暂存、终态边界按欠账重审最终结果、
 * strict 模式保留当前评审、epoch 过期丢弃。
 */
import { fingerprintAdvisorNote } from '../advisorCore';
import {
  advisorSeenFingerprints,
  discardAdvisorNotes,
  pushAdvisorNotes,
  takeAdvisorNotes,
} from '../advisorNotes';
import {
  DEFAULT_REVIEW_POLICY,
  beginReview,
  createReviewState,
  isReviewResultCurrent,
  planReviewAtBoundary,
  settleReview,
  supersedeReview,
} from '../reviewPolicyCore';

describe('advisorReviewSupersede', () => {
  it('续跑触发中止，旧评审结果零投递且清理暂存', () => {
    const threadId = 'supersede-abort';
    let state = beginReview(createReviewState(), new AbortController());
    const oldController = state.inFlight;
    const oldEpoch = state.epoch;
    // info 模拟旧评审已完成并暂存旁注（尚未投递）
    pushAdvisorNotes(threadId, [{ severity: 'blocker', text: '旧答案问题' }]);
    // info 新续跑开始：取代旧评审并清理暂存
    const superseded = supersedeReview(state);
    state = superseded.state;
    expect(superseded.cancelled).toBe(true);
    expect(oldController?.signal.aborted).toBe(true);
    expect(state.reviewOwed).toBe(true);
    // info 旧结果按代次与信号双重丢弃
    expect(settleReview(state, oldEpoch).accepted).toBe(false);
    expect(isReviewResultCurrent({ state, epoch: oldEpoch, signal: oldController?.signal })).toBe(false);
    // info 取消路径清理 notes 暂存，并撤销已见指纹供终态重审再次报告
    expect(discardAdvisorNotes(threadId)).toHaveLength(1);
    expect(takeAdvisorNotes(threadId)).toEqual([]);
    expect(advisorSeenFingerprints(threadId).has(fingerprintAdvisorNote('旧答案问题'))).toBe(false);
  });

  it('续跑终态边界按欠账重审最终结果并投递', () => {
    const threadId = 'supersede-terminal';
    let state = beginReview(createReviewState(), new AbortController());
    state = supersedeReview(state).state;
    // info 续跑轮结束：间隔 5 且无写入，常规节奏不调度，欠账必须调度
    const boundary = planReviewAtBoundary(state, {
      policy: { ...DEFAULT_REVIEW_POLICY, enabled: true, reviewInterval: 5, writeOnly: true },
      willContinue: false,
      hadWrites: false,
      isContinuation: true,
      terminalBoundary: true,
    });
    expect(boundary.scheduled).toBe(true);
    expect(boundary.state.reviewOwed).toBe(false);
    // info 重审登记并结算，最终结果可写入并投递
    const freshController = new AbortController();
    state = beginReview(boundary.state, freshController);
    const epoch = state.epoch;
    const settled = settleReview(state, epoch);
    expect(settled.accepted).toBe(true);
    expect(isReviewResultCurrent({ state: settled.state, epoch, signal: freshController.signal })).toBe(true);
    pushAdvisorNotes(threadId, [{ severity: 'concern', text: '最终结果仍有问题' }]);
    expect(takeAdvisorNotes(threadId)).toEqual([{ severity: 'concern', text: '最终结果仍有问题' }]);
  });

  it('strict 模式保留当前在途评审，不误杀', () => {
    const controller = new AbortController();
    const state = beginReview(createReviewState(), controller);
    const epoch = state.epoch;
    const superseded = supersedeReview(state, { keepInFlight: true });
    expect(superseded.cancelled).toBe(false);
    expect(controller.signal.aborted).toBe(false);
    expect(superseded.state.epoch).toBe(epoch);
    expect(settleReview(superseded.state, epoch).accepted).toBe(true);
    expect(isReviewResultCurrent({ state: superseded.state, epoch, signal: controller.signal })).toBe(true);
  });

  it('epoch 过期结果丢弃', () => {
    const state = beginReview(createReviewState(), new AbortController());
    const staleEpoch = state.epoch;
    const next = supersedeReview(state).state;
    expect(next.epoch).toBe(staleEpoch + 1);
    expect(settleReview(next, staleEpoch).accepted).toBe(false);
    expect(isReviewResultCurrent({ state: next, epoch: staleEpoch })).toBe(false);
    expect(isReviewResultCurrent({ state: next, epoch: next.epoch })).toBe(true);
  });

  it('新评审开始时中止旧在途评审并换代', () => {
    const oldController = new AbortController();
    const state = beginReview(createReviewState(), oldController);
    const oldEpoch = state.epoch;
    const freshController = new AbortController();
    const next = beginReview(state, freshController);
    expect(oldController.signal.aborted).toBe(true);
    expect(next.epoch).toBe(oldEpoch + 1);
    expect(next.inFlight).toBe(freshController);
    expect(settleReview(next, oldEpoch).accepted).toBe(false);
  });
});
