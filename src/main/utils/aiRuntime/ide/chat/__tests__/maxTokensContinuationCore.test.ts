// info maxTokensContinuationCore 单测：按单轮产出判定 max_tokens 续写依据与停止原因
import {
  classifyMaxTokensRoundKind,
  hasActionableMaxTokensBasis,
  resolveMaxTokensStopReason,
} from '../maxTokensContinuationCore';

describe('maxTokensContinuationCore 单轮判据', () => {
  it('有可见文本允许续写', () => {
    expect(hasActionableMaxTokensBasis({ visibleText: true, toolCalls: false })).toBe(true);
    expect(resolveMaxTokensStopReason({ visibleText: true, toolCalls: false })).toBeUndefined();
  });

  it('有工具调用允许续写（纯工具轮）', () => {
    expect(hasActionableMaxTokensBasis({ visibleText: false, toolCalls: true })).toBe(true);
    expect(resolveMaxTokensStopReason({ visibleText: false, toolCalls: true })).toBeUndefined();
  });

  it('仅思考/空轮停止续写', () => {
    expect(hasActionableMaxTokensBasis({ visibleText: false, toolCalls: false })).toBe(false);
    expect(resolveMaxTokensStopReason({ visibleText: false, toolCalls: false })).toBe(
      'no-actionable-output',
    );
  });

  it('流停类型按单轮产出分类', () => {
    expect(classifyMaxTokensRoundKind({ visibleText: true, toolCalls: false })).toBe('text');
    expect(classifyMaxTokensRoundKind({ visibleText: false, toolCalls: true })).toBe('text');
    expect(classifyMaxTokensRoundKind({ visibleText: false, toolCalls: false })).toBe('thinking');
  });
});
