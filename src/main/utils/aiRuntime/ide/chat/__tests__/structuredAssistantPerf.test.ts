/**
 * 结构化轮次构建器与载荷截断回归：文本/思考累积正确性、未截断时复用原数组引用。
 */
import { createStructuredTurnBuilder } from '../structuredAssistantCore';
import { truncateAssistantPayloadParts } from '../assistantPayloadSpillCore';

describe('structuredAssistantCore 累积与截断性能边界', () => {
  it('大量分段追加正文与思考后序列化内容完整且顺序不变', () => {
    const builder = createStructuredTurnBuilder();
    const chunks: string[] = [];
    for (let i = 0; i < 200; i += 1) {
      const piece = `片段${i}`;
      chunks.push(piece);
      builder.appendText(piece);
      builder.appendReasoning({ text: `想${i}` });
    }
    expect(builder.flattenText()).toBe(chunks.join(''));

    const parsed = JSON.parse(builder.serialize()) as {
      parts: Array<{ type: string; text?: string }>;
      reasoning?: Array<{ text: string }>;
    };
    const textPart = parsed.parts.find((part) => part.type === 'text');
    expect(textPart?.text).toBe(chunks.join(''));
    expect(parsed.reasoning?.[0]?.text).toBe(
      Array.from({ length: 200 }, (_, i) => `想${i}`).join(''),
    );
  });

  it('工具调用计数与文本/工具交错顺序不受分段刷新影响', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendText('前');
    builder.appendText('半');
    builder.pushTool('t1', 'read_file', { path: 'a' });
    builder.appendText('后');
    builder.fillResult('t1', 'ok', true);

    expect(builder.countToolCalls()).toBe(1);
    expect(builder.flattenText()).toBe('前半后');
    const parsed = JSON.parse(builder.serialize()) as {
      parts: Array<{ type: string; text?: string; result?: string; success?: boolean }>;
    };
    expect(parsed.parts.map((part) => part.type)).toEqual(['text', 'tool', 'text']);
    expect(parsed.parts[1]).toMatchObject({ result: 'ok', success: true });
  });

  it('无需截断时 truncateAssistantPayloadParts 复用原 parts 数组引用', () => {
    const parts = [
      { type: 'text' as const, text: 'plain' },
      { type: 'tool' as const, name: 'read_file', result: 'short' },
    ];
    const result = truncateAssistantPayloadParts(parts);
    expect(result.truncated).toBe(0);
    expect(result.parts).toBe(parts);
  });

  it('hasUnserializedChanges 跟踪内容变更，序列化后清零，避免无变更重复序列化', () => {
    const builder = createStructuredTurnBuilder();
    // 初始状态视为需要序列化（内容尚未落库）
    expect(builder.hasUnserializedChanges()).toBe(true);
    builder.appendText('正文');
    expect(builder.hasUnserializedChanges()).toBe(true);
    builder.serialize();
    // 无新内容时不应再判定为脏
    expect(builder.hasUnserializedChanges()).toBe(false);
    // 各类变更入口都会重新标记
    builder.pushTool('t1', 'read_file', { path: 'a' });
    builder.serialize();
    expect(builder.hasUnserializedChanges()).toBe(false);
    builder.fillResult('t1', 'ok', true);
    expect(builder.hasUnserializedChanges()).toBe(true);
    builder.serialize();
    builder.appendReasoning({ text: '思考' });
    expect(builder.hasUnserializedChanges()).toBe(true);
    builder.serialize();
    builder.markStepBoundary();
    expect(builder.hasUnserializedChanges()).toBe(true);
  });
});
