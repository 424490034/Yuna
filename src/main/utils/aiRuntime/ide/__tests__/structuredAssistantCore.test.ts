// src/main/utils/aiRuntime/ide/__tests__/structuredAssistantCore.test.ts
import {
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
  stringifyAgentAssistantPayload,
  dedupeToolUseIds,
  createStructuredTurnBuilder,
} from '../chat/structuredAssistantCore';

/** 序列化→解析往返一致性 */
describe('structuredAssistantCore', () => {
  it('roundtrip: serialize 后 parse 返回等价 payload', () => {
    const b = createStructuredTurnBuilder();
    b.appendText('开始分析');
    b.pushTool('call-1', 'read_file', { relPath: 'a.ts' });
    b.fillResult('call-1', '文件内容', true);
    b.appendText('完成');
    const raw = b.serialize();
    expect(isStructuredAssistantMessage(raw)).toBe(true);
    const p = parseAgentAssistantPayload(raw);
    expect(p).not.toBeNull();
    // 期望块序列：前文本 / 工具 / 后文本（fillResult 原地回填不产生新块）
    expect(p!.parts).toHaveLength(3);
    expect(p!.parts[1]).toMatchObject({ type: 'tool', toolUseId: 'call-1', name: 'read_file', success: true });
  });

  it('中断轮：未 fillResult 的 tool part 序列化为 result 空串 + success false', () => {
    const b = createStructuredTurnBuilder();
    b.pushTool('call-2', 'run_command', { command: 'pnpm build' });
    const p = parseAgentAssistantPayload(b.serialize())!;
    expect(p.parts[0]).toMatchObject({ type: 'tool', result: '', success: false });
  });

  it('flattenText 只含文本块，工具块忽略', () => {
    const b = createStructuredTurnBuilder();
    b.appendText('A');
    b.pushTool('c', 'glob', {});
    b.fillResult('c', 'x.ts', true);
    b.appendText('B');
    expect(b.flattenText()).toBe('AB');
  });

  it('countToolCalls 统计 tool 块数量', () => {
    const b = createStructuredTurnBuilder();
    b.pushTool('c1', 'glob', {});
    b.fillResult('c1', '', true);
    b.pushTool('c2', 'grep', {});
    b.fillResult('c2', '', false);
    expect(b.countToolCalls()).toBe(2);
  });

  it('畸形 JSON parse 返回 null', () => {
    expect(parseAgentAssistantPayload('{"_asyncAssistant":1,')).toBeNull();
    expect(parseAgentAssistantPayload('纯文本消息')).toBeNull();
    expect(parseAgentAssistantPayload('{"_asyncAssistant":2,"v":1,"parts":[]}')).toBeNull();
  });

  it('dedupeToolUseIds 去除重复 toolUseId 保留首次', () => {
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'text', text: 'x' },
        { type: 'tool', toolUseId: 'd', name: 'a', args: {}, result: '1', success: true },
        { type: 'tool', toolUseId: 'd', name: 'a', args: {}, result: '2', success: true },
      ],
    });
    const p = parseAgentAssistantPayload(raw)!;
    expect(dedupeToolUseIds(p).parts).toHaveLength(2);
  });

  it('isEmpty 空构建器返回 true', () => {
    expect(createStructuredTurnBuilder().isEmpty()).toBe(true);
  });
});
