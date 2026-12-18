/**
 * @jest-environment node
 */
// info step 级瞬态失败重试安全门纯核心测试：安全门、独立 5 次预算、退避与 Retry-After 边界
import {
  buildStepRetryReplayMessages,
  decideStepRetry,
  type StepRetryGateInput,
} from '../stepRetryGateCore';
import {
  TRANSPORT_RETRY_INITIAL_DELAY_MS,
  TRANSPORT_RETRY_MAX_DELAY_MS,
  TRANSPORT_RETRY_MAX_RETRIES,
} from '../../../core/transportRetryPolicyCore';

/** 构造默认可重试入参（便于逐字段断言拒绝分支） */
const baseInput = (overrides: Partial<StepRetryGateInput> = {}): StepRetryGateInput => ({
  timedOut: false,
  aborted: false,
  retryable: true,
  stepHadOutput: false,
  hasOpenToolCalls: false,
  malformedFunctionCall: false,
  usageLimit: false,
  signedContentRejection: false,
  transportRetriesExhausted: false,
  failedAttempts: 0,
  random: () => 0.5,
  ...overrides,
});

describe('decideStepRetry', () => {
  it('当前失败 step 自身零输出且可重试时允许重试，首次退避 500ms', () => {
    const decision = decideStepRetry(baseInput());
    expect(decision).toEqual({ retry: true, delayMs: TRANSPORT_RETRY_INITIAL_DELAY_MS });
  });

  it('每个 step 独立 5 次重试预算：第 5 次仍可重试，第 6 次拒绝', () => {
    expect(decideStepRetry(baseInput({ failedAttempts: 4 })).retry).toBe(true);
    expect(decideStepRetry(baseInput({ failedAttempts: TRANSPORT_RETRY_MAX_RETRIES }))).toEqual({
      retry: false,
      delayMs: 0,
      rejectReason: 'max_attempts',
    });
  });

  it('退避倍增且封顶 10s，支持 maxRetries/random 注入', () => {
    expect(decideStepRetry(baseInput({ failedAttempts: 1 })).delayMs).toBe(1000);
    expect(decideStepRetry(baseInput({ failedAttempts: 3 })).delayMs).toBe(4000);
    expect(decideStepRetry(baseInput({ failedAttempts: 4 })).delayMs).toBe(
      TRANSPORT_RETRY_INITIAL_DELAY_MS * 16,
    );
    expect(decideStepRetry(baseInput({ failedAttempts: 10, maxRetries: 20 })).delayMs).toBe(
      TRANSPORT_RETRY_MAX_DELAY_MS,
    );
    expect(decideStepRetry(baseInput({ failedAttempts: 0, random: () => 0 })).delayMs).toBe(450);
    expect(decideStepRetry(baseInput({ failedAttempts: 0, random: () => 1 })).delayMs).toBe(550);
  });

  it('Retry-After 不超过本地封顶时优先采用，超过封顶拒绝本次重试', () => {
    expect(decideStepRetry(baseInput({ retryAfterMs: 3000 }))).toEqual({
      retry: true,
      delayMs: 3000,
    });
    expect(decideStepRetry(baseInput({ retryAfterMs: TRANSPORT_RETRY_MAX_DELAY_MS })).delayMs).toBe(
      TRANSPORT_RETRY_MAX_DELAY_MS,
    );
    expect(decideStepRetry(baseInput({ retryAfterMs: 30_000 }))).toEqual({
      retry: false,
      delayMs: 0,
      rejectReason: 'retry_after_exceeded',
    });
  });

  it('中止/超时优先拒绝（不重放）', () => {
    expect(decideStepRetry(baseInput({ aborted: true }))).toMatchObject({
      retry: false,
      rejectReason: 'aborted',
    });
    expect(decideStepRetry(baseInput({ timedOut: true, aborted: true }))).toMatchObject({
      retry: false,
      rejectReason: 'aborted',
    });
    expect(decideStepRetry(baseInput({ timedOut: true }))).toMatchObject({
      retry: false,
      rejectReason: 'timed_out',
    });
  });

  it('用量上限/签名拒绝/传输耗尽/不可重试/畸形调用/未回工具/本步已产出均拒绝', () => {
    expect(decideStepRetry(baseInput({ usageLimit: true })).rejectReason).toBe('usage_limit');
    expect(decideStepRetry(baseInput({ signedContentRejection: true })).rejectReason).toBe(
      'signed_content_rejection',
    );
    expect(decideStepRetry(baseInput({ transportRetriesExhausted: true })).rejectReason).toBe(
      'transport_exhausted',
    );
    expect(decideStepRetry(baseInput({ retryable: false })).rejectReason).toBe('not_retryable');
    expect(decideStepRetry(baseInput({ malformedFunctionCall: true })).rejectReason).toBe(
      'malformed_function_call',
    );
    expect(decideStepRetry(baseInput({ hasOpenToolCalls: true })).rejectReason).toBe(
      'open_tool_calls',
    );
    expect(decideStepRetry(baseInput({ stepHadOutput: true })).rejectReason).toBe(
      'step_had_output',
    );
  });

  it('非法次数按 0 处理，不产生负退避或 NaN', () => {
    expect(decideStepRetry(baseInput({ failedAttempts: -2 })).delayMs).toBe(500);
    expect(decideStepRetry(baseInput({ failedAttempts: Number.NaN })).delayMs).toBe(500);
  });
});

describe('buildStepRetryReplayMessages', () => {
  it('按「本轮基础历史 + 已完成步骤产出」顺序拼接并返回新数组', () => {
    const turnMessages = [
      { role: 'user' as const, content: '制作演示文稿' },
    ];
    const completedStepMessages = [
      { role: 'assistant' as const, content: '第一步产出' },
      { role: 'tool' as const, content: [] },
    ];
    const replay = buildStepRetryReplayMessages(turnMessages, completedStepMessages);
    expect(replay).toHaveLength(3);
    expect(replay[0]).toBe(turnMessages[0]);
    expect(replay[1]).toBe(completedStepMessages[0]);
    expect(replay[2]).toBe(completedStepMessages[1]);
    // info 入参保持不可变：重建流不反向污染历史与已完成步骤累积器
    expect(turnMessages).toHaveLength(1);
    expect(completedStepMessages).toHaveLength(2);
    expect(replay).not.toBe(turnMessages);
  });
});
