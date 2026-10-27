/**
 * thinkingEstimateCore 单测：思考块估算口径
 * 能力位声明回放 → 思考计入；未声明 → 排除并统计差值。
 */
import {
  decideReasoningStripForProjection,
  endpointReplaysThinking,
} from '../thinkingEstimateCore';

/** 构造含 reasoning part 的 assistant 投影内容（与 ModelMessage JSON.stringify 形态一致） */
function projectionWithReasoning(text: string): string {
  return JSON.stringify([
    { type: 'reasoning', text },
    { type: 'text', text: '结论' },
  ]);
}

describe('endpointReplaysThinking', () => {
  it('能力位缺省 → 不回放（剥离）', () => {
    expect(endpointReplaysThinking(undefined)).toBe(false);
    expect(endpointReplaysThinking({})).toBe(false);
  });

  it('任一回放能力位声明 → 回放', () => {
    expect(endpointReplaysThinking({ requiresReasoningContentForToolCalls: true })).toBe(true);
    expect(endpointReplaysThinking({ requiresReasoningContentForAllAssistantTurns: true })).toBe(true);
    expect(endpointReplaysThinking({ replayReasoningContentWhenAvailable: true })).toBe(true);
    expect(endpointReplaysThinking({ requiresThinkingAsText: true })).toBe(true);
    expect(endpointReplaysThinking({ requestsReasoningEncryptedContent: true })).toBe(true);
  });
});

describe('decideReasoningStripForProjection', () => {
  it('回放端点：思考全文计入（零排除）', () => {
    const decision = decideReasoningStripForProjection({
      capabilities: { replayReasoningContentWhenAvailable: true },
      content: projectionWithReasoning('思考过程'),
    });
    expect(decision).toEqual({ countReasoning: true, strippedChars: 0 });
  });

  it('无能力位端点：思考排除并统计字符差值', () => {
    const decision = decideReasoningStripForProjection({
      capabilities: undefined,
      content: projectionWithReasoning('思考 ABC'),
    });
    expect(decision.countReasoning).toBe(false);
    expect(decision.strippedChars).toBe('思考 ABC'.length);
  });

  it('多个 reasoning 块差值累加；无思考块差值为 0', () => {
    const multi = JSON.stringify([
      { type: 'reasoning', text: 'aaa' },
      { type: 'text', text: 'x' },
      { type: 'reasoning', text: 'bbbb' },
    ]);
    const decision = decideReasoningStripForProjection({ capabilities: undefined, content: multi });
    expect(decision.strippedChars).toBe(7);
    const plain = decideReasoningStripForProjection({
      capabilities: undefined,
      content: JSON.stringify([{ type: 'text', text: '正文' }]),
    });
    expect(plain.strippedChars).toBe(0);
  });

  it('转义字符（换行/引号）还原后按解码长度统计', () => {
    const decision = decideReasoningStripForProjection({
      capabilities: undefined,
      content: JSON.stringify([{ type: 'reasoning', text: 'a\n"b"' }]),
    });
    expect(decision.strippedChars).toBe('a\n"b"'.length);
  });
});
