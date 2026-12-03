/** 原生压缩签名回放：模型/工具修订门控与块形状 */
import {
  buildCompactionReplayMessage,
  planCrossProviderHandoff,
} from '../compactionReplayCore';

/** 构造基础输入 */
function base() {
  return {
    summary: '摘要',
    signature: 'sig-1',
    modelId: 'claude-x',
    currentModelId: 'claude-x',
    apiProtocol: 'anthropic-messages',
  };
}

describe('原生压缩签名回放', () => {
  it('同模型同工具时输出 compaction user 块', () => {
    expect(buildCompactionReplayMessage(base())).toEqual({
      role: 'user',
      content: [{ type: 'compaction', content: '摘要', signature: 'sig-1' }],
    });
  });

  it('模型切换或工具修订变化时拒绝回放', () => {
    expect(buildCompactionReplayMessage({ ...base(), currentModelId: 'other' })).toBeNull();
    expect(
      buildCompactionReplayMessage({
        ...base(),
        toolsRevision: 'rev-1',
        currentToolsRevision: 'rev-2',
      }),
    ).toBeNull();
  });

  it('非 Anthropic 协议或缺签名时拒绝回放', () => {
    expect(buildCompactionReplayMessage({ ...base(), apiProtocol: 'openai-responses' })).toBeNull();
    expect(buildCompactionReplayMessage({ ...base(), signature: '' })).toBeNull();
  });
});

describe('planCrossProviderHandoff 跨 provider 切换判定', () => {
  const baseInput = {
    currentProvider: 'anthropic',
    nextProvider: 'openai',
    currentApiProtocol: 'anthropic-messages',
    nextApiProtocol: 'openai-responses',
    hasNativeCompaction: true,
    nextCanReadNativeCompaction: false,
    pendingHistoryTokens: 200_000,
    nextContextWindowTokens: 128_000,
  };

  it('同 provider 无需 handoff', () => {
    expect(
      planCrossProviderHandoff({
        ...baseInput,
        nextProvider: 'anthropic',
        nextApiProtocol: 'anthropic-messages',
      }),
    ).toMatchObject({ handoffRequired: false, reason: 'same-provider' });
  });

  it('无 native 压缩或目标可读时无需 handoff', () => {
    expect(
      planCrossProviderHandoff({ ...baseInput, hasNativeCompaction: false }),
    ).toMatchObject({ handoffRequired: false, reason: 'no-native-compaction' });
    expect(
      planCrossProviderHandoff({ ...baseInput, nextCanReadNativeCompaction: true }),
    ).toMatchObject({ handoffRequired: false, reason: 'next-can-read' });
  });

  it('目标不可读 native 且历史装不下时要求先 handoff', () => {
    expect(planCrossProviderHandoff(baseInput)).toMatchObject({
      handoffRequired: true,
      reason: 'handoff-required',
    });
  });

  it('目标不可读 native 但历史装得下时无需 handoff', () => {
    expect(
      planCrossProviderHandoff({
        ...baseInput,
        pendingHistoryTokens: 10_000,
        nextContextWindowTokens: 128_000,
        outputReserveTokens: 8_000,
      }),
    ).toMatchObject({ handoffRequired: false, reason: 'fits-window' });
  });
});
