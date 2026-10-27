/**
 * 轮次思考落库提取：从结构化 assistant 载荷还原本轮思考纯文本。
 */
import {
  createStructuredTurnBuilder,
  stringifyAgentAssistantPayload,
} from '../structuredAssistantCore';
import { extractTurnThinking } from '../thinkingPersistCore';

describe('extractTurnThinking', () => {
  it('从流事件累积的 reasoning 块提取思考文本', () => {
    // info 模拟本轮真实流：两次思考增量 + 正文
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '先分析' });
    builder.appendReasoning({ text: '再执行' });
    builder.appendText('最终答案');

    expect(extractTurnThinking(builder.serialize())).toBe('先分析再执行');

    expect(
      extractTurnThinking(
        stringifyAgentAssistantPayload({
          _asyncAssistant: 1,
          v: 1,
          parts: [{ type: 'text', text: '答案' }],
          reasoning: [
            { text: '第一段' },
            { text: '第二段' },
          ],
        }),
      ),
    ).toBe('第一段\n\n第二段');
  });

  it('无思考 / 仅脱敏块 / 非结构化内容返回 undefined', () => {
    expect(
      extractTurnThinking(
        stringifyAgentAssistantPayload({
          _asyncAssistant: 1,
          v: 1,
          parts: [{ type: 'text', text: '答案' }],
        }),
      ),
    ).toBeUndefined();
    expect(
      extractTurnThinking(
        stringifyAgentAssistantPayload({
          _asyncAssistant: 1,
          v: 1,
          parts: [{ type: 'text', text: '答案' }],
          reasoning: [{ text: '', redactedData: 'redacted' }],
        }),
      ),
    ).toBeUndefined();
    expect(extractTurnThinking('普通文本回复')).toBeUndefined();
    expect(extractTurnThinking('')).toBeUndefined();
  });

  it('尾部夹带裸文本的旧载荷仍可提取思考', () => {
    const raw = `${stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'text', text: '答案' }],
      reasoning: [{ text: '旧思考' }],
    })} 尾巴裸文本`;

    expect(extractTurnThinking(raw)).toBe('旧思考');
  });
});
