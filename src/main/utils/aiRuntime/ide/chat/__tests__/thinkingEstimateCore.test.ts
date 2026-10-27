/**
 * thinkingEstimateCore 单测：思考块估算口径
 * 能力位声明回放 → 思考计入；未声明 → 排除并统计差值。
 * 协议维度：协议矩阵标定思考回放（anthropic-messages/bedrock-converse 等）的协议恒计入。
 */
import {
  decideReasoningStripForProjection,
  endpointReplaysThinking,
  stripReasoningFromProjection,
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

  it('协议矩阵标定思考回放 → 恒回放（能力位不参与）', () => {
    // info anthropic-messages 思考真实上送（协议矩阵 thinkingReplay: true），估算恒计入
    expect(endpointReplaysThinking(undefined, 'anthropic-messages')).toBe(true);
    expect(endpointReplaysThinking({}, 'anthropic-messages')).toBe(true);
    expect(endpointReplaysThinking({}, 'bedrock-converse')).toBe(true);
    expect(endpointReplaysThinking({}, 'openai-responses')).toBe(true);
  });

  it('未标定回放的协议 → 维持能力位判定', () => {
    expect(endpointReplaysThinking(undefined, 'openai-completions')).toBe(false);
    expect(endpointReplaysThinking(undefined, 'google-gemini')).toBe(false);
    expect(
      endpointReplaysThinking({ replayReasoningContentWhenAvailable: true }, 'openai-completions'),
    ).toBe(true);
    // info 未知协议保守回退能力位（矩阵口径：未知按 false）
    expect(endpointReplaysThinking(undefined, 'unknown-protocol')).toBe(false);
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
      content: projectionWithReasoning('a\n"b"'),
    });
    expect(decision.strippedChars).toBe('a\n"b"'.length);
  });

  it('协议标定思考回放 → 思考计入（不排除）', () => {
    const decision = decideReasoningStripForProjection({
      capabilities: undefined,
      content: projectionWithReasoning('思考过程'),
      apiProtocol: 'anthropic-messages',
    });
    expect(decision).toEqual({ countReasoning: true, strippedChars: 0 });
  });

  it('未标定协议维持能力位判定（既有口径不回归）', () => {
    const decision = decideReasoningStripForProjection({
      capabilities: undefined,
      content: projectionWithReasoning('思考 ABC'),
      apiProtocol: 'openai-completions',
    });
    expect(decision.countReasoning).toBe(false);
    expect(decision.strippedChars).toBe('思考 ABC'.length);
  });
});

describe('stripReasoningFromProjection', () => {
  it('转义思考块整体替换为空壳，其余内容原样保留', () => {
    // info 块内含换行与引号转义：锁定「整体替换」语义（不残留转义原文）
    const projected = JSON.stringify([
      { type: 'reasoning', text: 'a\n"b"\\尾' },
      { type: 'text', text: '结论' },
    ]);
    const stripped = stripReasoningFromProjection(projected);
    expect(stripped).not.toContain('a\\n\\"b\\"');
    expect(stripped).toContain('{"type":"reasoning","text":""');
    expect(stripped).toContain('结论');
    // info 剥离后仍为合法 JSON（解析校验）
    const parsed = JSON.parse(stripped) as Array<{ type: string; text?: string }>;
    expect(parsed[0]?.text).toBe('');
    expect(parsed[1]?.text).toBe('结论');
  });

  it('无思考块投影原样返回', () => {
    const projected = JSON.stringify([{ type: 'text', text: '正文' }]);
    expect(stripReasoningFromProjection(projected)).toBe(projected);
  });
});
