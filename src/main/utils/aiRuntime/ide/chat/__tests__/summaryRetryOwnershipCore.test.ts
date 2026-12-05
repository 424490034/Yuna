/**
 * summaryRetryOwnershipCore 测试：摘要内层重试归属（最后候选 + 最后方法才拥有）。
 */
import {
  resolveSummaryRetryOwnership,
  SUMMARY_INNER_RETRY_MAX,
} from '../summaryRetryOwnershipCore';

describe('resolveSummaryRetryOwnership', () => {
  it('最后候选 + 最后方法拥有内层重试', () => {
    expect(
      resolveSummaryRetryOwnership({
        isLastCandidate: true,
        isLastMethod: true,
        attempt: 0,
      }),
    ).toEqual({ allowInnerRetry: true, owner: 'last-candidate-last-method' });
  });

  it('非最后候选或非最后方法不拥有内层重试（交给外层）', () => {
    expect(
      resolveSummaryRetryOwnership({
        isLastCandidate: false,
        isLastMethod: true,
        attempt: 0,
      }),
    ).toEqual({ allowInnerRetry: false, owner: 'outer-layer' });
    expect(
      resolveSummaryRetryOwnership({
        isLastCandidate: true,
        isLastMethod: false,
        attempt: 0,
      }),
    ).toEqual({ allowInnerRetry: false, owner: 'outer-layer' });
  });

  it('内层重试预算耗尽后不再重试', () => {
    expect(
      resolveSummaryRetryOwnership({
        isLastCandidate: true,
        isLastMethod: true,
        attempt: SUMMARY_INNER_RETRY_MAX,
      }),
    ).toEqual({ allowInnerRetry: false, owner: 'exhausted' });
  });

  it('可注入独立预算（便于组合用例验证）', () => {
    expect(
      resolveSummaryRetryOwnership({
        isLastCandidate: true,
        isLastMethod: true,
        attempt: 1,
        maxAttempts: 2,
      }),
    ).toEqual({ allowInnerRetry: true, owner: 'last-candidate-last-method' });
  });
});
