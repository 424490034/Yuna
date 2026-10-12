/**
 * @jest-environment node
 */
// info replayPolicyCore 单元测试：剔除 provider 级拒绝助手消息
import {
  filterProviderReplayMessages,
  isProviderRefusalMessage,
  type ReplayAssistantLike,
} from '../replayPolicyCore';

describe('isProviderRefusalMessage', () => {
  it('error + refusal 判定为拒绝', () => {
    expect(isProviderRefusalMessage({ role: 'assistant', stopReason: 'error', stopDetails: { type: 'refusal' } })).toBe(true);
  });

  it('error + sensitive 判定为拒绝', () => {
    expect(isProviderRefusalMessage({ role: 'assistant', stopReason: 'error', stopDetails: { type: 'sensitive' } })).toBe(true);
  });

  it('非 error 停止原因不判定', () => {
    expect(isProviderRefusalMessage({ role: 'assistant', stopReason: 'stop', stopDetails: { type: 'refusal' } })).toBe(false);
  });

  it('error 但非 refusal/sensitive 不判定', () => {
    expect(isProviderRefusalMessage({ role: 'assistant', stopReason: 'error', stopDetails: { type: 'timeout' } })).toBe(false);
  });
});

describe('filterProviderReplayMessages', () => {
  it('剔除拒绝助手消息，保留其余', () => {
    const messages: ReplayAssistantLike[] = [
      { role: 'user' },
      { role: 'assistant', stopReason: 'error', stopDetails: { type: 'refusal' } },
      { role: 'assistant', stopReason: 'stop' },
      { role: 'assistant', stopReason: 'error', stopDetails: { type: 'sensitive' } },
    ];
    const filtered = filterProviderReplayMessages(messages);
    expect(filtered).toHaveLength(2);
    expect(filtered[0]).toBe(messages[0]);
    expect(filtered[1]).toBe(messages[2]);
  });
});
