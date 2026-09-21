import {
  parseAgentAssistantPayload,
  parseAgentAssistantPayloadRepaired,
  stringifyAgentAssistantPayload,
} from '../structuredAssistantCore';

/** 构造合法包络（text + tool 各一条） */
function buildPayload(): string {
  return stringifyAgentAssistantPayload({
    _asyncAssistant: 1,
    v: 1,
    parts: [
      { type: 'tool', toolUseId: 'call_1', name: 'edit_file', args: { path: 'a.ts' }, result: 'error: x', success: false },
      { type: 'text', text: '结论：需要人工处理。' },
    ],
  });
}

describe('parseAgentAssistantPayloadRepaired', () => {
  it('合法包络原样解析', () => {
    const raw = buildPayload();
    const p = parseAgentAssistantPayloadRepaired(raw);
    expect(p).not.toBeNull();
    expect(p?.parts).toHaveLength(2);
  });

  it('包络 + 尾部裸文本：按最长前缀恢复，丢弃尾部垃圾', () => {
    const polluted = `${buildPayload()}\n{补丁未应用 5 项: a.ts（context-mismatch）}\n{补丁未应用 5 项: b.ts}\n`;
    const p = parseAgentAssistantPayloadRepaired(polluted);
    expect(p).not.toBeNull();
    expect(p?.parts).toHaveLength(2);
    expect(p?.parts[1]).toEqual({ type: 'text', text: '结论：需要人工处理。' });
  });

  it('严格 parse 成功时与 strict 结果一致', () => {
    const raw = buildPayload();
    expect(parseAgentAssistantPayloadRepaired(raw)).toEqual(
      parseAgentAssistantPayload(raw),
    );
  });

  it('非结构化内容返回 null', () => {
    expect(parseAgentAssistantPayloadRepaired('普通文本回复')).toBeNull();
    expect(parseAgentAssistantPayloadRepaired('')).toBeNull();
  });

  it('完全畸形（无可解析前缀）返回 null', () => {
    expect(parseAgentAssistantPayloadRepaired('{"_asyncAssistant":1,"broken')).toBeNull();
  });
});
