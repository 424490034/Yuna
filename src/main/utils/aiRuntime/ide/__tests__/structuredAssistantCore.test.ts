// src/main/utils/aiRuntime/ide/__tests__/structuredAssistantCore.test.ts
import {
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
  stringifyAgentAssistantPayload,
  dedupeToolUseIds,
  createStructuredTurnBuilder,
  budgetToolResults,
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

  it('budgetToolResults: 超预算从旧到新整条替换，最新块恒保留', () => {
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'text', text: '轮1' },
        { type: 'tool', toolUseId: 'c1', name: 'read_file', args: {}, result: 'x'.repeat(50), success: true },
        { type: 'tool', toolUseId: 'c2', name: 'grep', args: {}, result: 'keep', success: true },
      ],
    });
    const p = parseAgentAssistantPayload(raw)!;
    // info 总和超预算：旧块整条替换为占位（含原长度），最新块恒保留
    const out = budgetToolResults(p, 20);
    expect((out.parts[1] as { type: 'tool'; result: string }).result).toBe(
      '...(truncated for context budget; original 50 chars)',
    );
    expect((out.parts[2] as { type: 'tool'; result: string }).result).toBe('keep');
    // info 文本块不受预算影响
    expect(out.parts[0]).toMatchObject({ type: 'text', text: '轮1' });
  });

  it('budgetToolResults: 未超限返回原 payload 引用', () => {
    const p = parseAgentAssistantPayload(
      stringifyAgentAssistantPayload({
        _asyncAssistant: 1,
        v: 1,
        parts: [{ type: 'tool', toolUseId: 'c', name: 'a', args: {}, result: 'short', success: true }],
      }),
    )!;
    expect(budgetToolResults(p, 40000)).toBe(p);
  });

  it('budgetToolResults: 超预算从最旧块开始替换，最新块恒保留', () => {
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'tool', toolUseId: 'a', name: 'glob', args: {}, result: 'short', success: true },
        { type: 'tool', toolUseId: 'b', name: 'grep', args: {}, result: 'z'.repeat(80), success: false },
      ],
    });
    const p = parseAgentAssistantPayload(raw)!;
    const out = budgetToolResults(p, 30);
    // info 总和超预算：最旧块整条替换为占位；最新块恒保留（即使更大——当前回合结果需完整读取）
    expect((out.parts[0] as { type: 'tool'; result: string }).result).toBe(
      '...(truncated for context budget; original 5 chars)',
    );
    expect((out.parts[1] as { type: 'tool'; result: string }).result).toBe('z'.repeat(80));
  });

  // info 协议扩展字段（resultStructured/subParent/subDepth）：与渲染层 agentStructuredMessage 及统一数据源互通
  it('pushTool/fillResult 支持多模态 resultStructured 并随 serialize 往返保留', () => {
    const b = createStructuredTurnBuilder();
    const structured = [
      { type: 'text' as const, text: '识别结果：登录页' },
      { type: 'image' as const, source: { type: 'base64', media_type: 'image/png', data: 'iVBOR' } },
    ];
    b.pushTool('call-s1', 'view_image', { relPath: 'a.png' }, structured);
    b.fillResult('call-s1', '图片已读取', true, structured);
    const p = parseAgentAssistantPayload(b.serialize())!;
    const tool = p.parts[0] as (typeof p.parts)[number] & {
      type: 'tool';
      result: string;
      resultStructured?: unknown;
    };
    expect(tool.resultStructured).toEqual(structured);
    expect(tool.result).toBe('图片已读取');
  });

  it('fillResult 未传 resultStructured 时不覆盖已存值，未传 pushTool 时字段不落盘', () => {
    const b = createStructuredTurnBuilder();
    b.pushTool('call-s2', 'glob', {});
    const raw = b.serialize();
    expect(raw).not.toContain('resultStructured');
    expect(raw).not.toContain('subParent');
    expect(parseAgentAssistantPayload(raw)).not.toBeNull();
  });

  it('parse 容忍合法 resultStructured/subParent/subDepth（外部统一数据源数据可读）', () => {
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        {
          type: 'tool',
          toolUseId: 'call-n1',
          name: 'TaskCreate',
          args: {},
          result: 'ok',
          success: true,
          resultStructured: [{ type: 'tool_reference', tool_name: 'glob' }],
          subParent: 'call-parent',
          subDepth: 1,
        },
      ],
    });
    const p = parseAgentAssistantPayload(raw)!;
    expect(p.parts[0]).toMatchObject({
      subParent: 'call-parent',
      subDepth: 1,
    });
  });

  it('parse 拒绝畸形 resultStructured/subParent/subDepth', () => {
    const base = { type: 'tool', toolUseId: 'c', name: 'a', args: {}, result: 'r', success: true };
    const buildPayload = (extra: Record<string, unknown>): string =>
      stringifyAgentAssistantPayload({
        _asyncAssistant: 1,
        v: 1,
        parts: [{ ...base, ...extra } as unknown as (typeof base) & { type: 'tool' }],
      });
    expect(parseAgentAssistantPayload(buildPayload({ resultStructured: [{ type: 'unknown-block' }] }))).toBeNull();
    expect(parseAgentAssistantPayload(buildPayload({ subParent: 123 }))).toBeNull();
    expect(parseAgentAssistantPayload(buildPayload({ subDepth: 'one' }))).toBeNull();
  });
});
