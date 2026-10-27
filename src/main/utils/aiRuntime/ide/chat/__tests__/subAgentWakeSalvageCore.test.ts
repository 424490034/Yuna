/**
 * subAgentWakeSalvageCore 单测：wake salvage 门控真值表。
 *
 * 门控语义：失败重试的 salvage 仅在「非中止 + 已见过 assistant 消息产出 + 未达重试上限」时启用；
 * 首响应即失败的请求没有可打捞的产出，不做无意义 salvage。
 */
import { shouldSalvageRetrySubagent } from '../subAgentWakeSalvageCore';

describe('shouldSalvageRetrySubagent', () => {
  it('非中止 + 已见过 assistant 产出 + 未达上限：启用 salvage 重试', () => {
    expect(
      shouldSalvageRetrySubagent({
        abortLike: false,
        sawAssistantMessage: true,
        retriesUsed: 0,
        maxRetries: 2,
      }),
    ).toBe(true);
    expect(
      shouldSalvageRetrySubagent({
        abortLike: false,
        sawAssistantMessage: true,
        retriesUsed: 1,
        maxRetries: 2,
      }),
    ).toBe(true);
  });

  it('未见过 assistant 产出（首响应即失败）：不启用（无产出可打捞）', () => {
    expect(
      shouldSalvageRetrySubagent({
        abortLike: false,
        sawAssistantMessage: false,
        retriesUsed: 0,
        maxRetries: 2,
      }),
    ).toBe(false);
  });

  it('中止类失败：恒不启用', () => {
    expect(
      shouldSalvageRetrySubagent({
        abortLike: true,
        sawAssistantMessage: true,
        retriesUsed: 0,
        maxRetries: 2,
      }),
    ).toBe(false);
  });

  it('达重试上限：不启用', () => {
    expect(
      shouldSalvageRetrySubagent({
        abortLike: false,
        sawAssistantMessage: true,
        retriesUsed: 2,
        maxRetries: 2,
      }),
    ).toBe(false);
  });
});
