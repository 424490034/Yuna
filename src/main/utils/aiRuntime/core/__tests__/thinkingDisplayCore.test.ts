/**
 * @jest-environment node
 */
// info 思考展示模式单测：隐藏优先、进度更新次之、都未开启保持默认
import { resolveThinkingDisplay } from '../thinkingDisplayCore';

describe('resolveThinkingDisplay', () => {
  it('进度更新 → updates', () => {
    expect(resolveThinkingDisplay({ thinkingProgressUpdates: true })).toBe('updates');
  });

  it('隐藏摘要优先于进度更新', () => {
    expect(
      resolveThinkingDisplay({ thinkingProgressUpdates: true, hideThinkingSummary: true }),
    ).toBe('omitted');
  });

  it('都未开启或未提供返回 undefined', () => {
    expect(resolveThinkingDisplay(undefined)).toBeUndefined();
    expect(resolveThinkingDisplay({})).toBeUndefined();
    expect(resolveThinkingDisplay({ thinkingProgressUpdates: false })).toBeUndefined();
  });
});
