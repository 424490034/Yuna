/** 原生压缩签名回放：模型/工具修订门控与块形状 */
import { buildCompactionReplayMessage } from '../compactionReplayCore';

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
