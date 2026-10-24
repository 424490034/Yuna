/**
 * 思考块持久化与回放测试 — thinking 模式历史必须回传 reasoning（含 Anthropic 签名）
 */
import { buildAssistantModelMessages } from '../chatHistoryReplayCore';
import {
  budgetToolResults,
  createStructuredTurnBuilder,
  parseAgentAssistantPayload,
  stringifyAgentAssistantPayload,
  stripReasoningIntegrityFromPayloadJson,
  REASONING_BLOCK_MAX_CHARS,
  REASONING_SIGNATURE_MAX_CHARS,
  REASONING_TOTAL_MAX_CHARS,
  type AgentAssistantPayload,
} from '../structuredAssistantCore';

/** 解析载荷，解析失败时直接中断（避免非空断言） */
const parse = (raw: string): AgentAssistantPayload => {
  const payload = parseAgentAssistantPayload(raw);
  if (!payload) {
    throw new Error('载荷解析失败');
  }
  return payload;
};

/** 取首条回放消息的内容块数组 */
const contentOfFirst = (content: string): Array<Record<string, unknown>> => {
  const [message] = buildAssistantModelMessages(content);
  if (!message || typeof message.content === 'string') {
    throw new Error('回放消息形态不符');
  }
  return message.content as unknown as Array<Record<string, unknown>>;
};

/** 取全部回放消息的内容块数组（字符串内容归一为空数组） */
const contentOfAll = (content: string): Array<Array<Record<string, unknown>>> =>
  buildAssistantModelMessages(content).map((message) =>
    typeof message.content === 'string'
      ? []
      : (message.content as unknown as Array<Record<string, unknown>>),
  );

describe('createStructuredTurnBuilder（思考块落库）', () => {
  it('同响应思考增量合并为一块，签名单独到达时附着', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '先看' });
    builder.appendReasoning({ text: '目录' });
    builder.appendReasoning({ text: '', signature: 'sig_1' });
    builder.appendText('正文');
    const payload = parse(builder.serialize());
    expect(payload.reasoning).toEqual([{ text: '先看目录', signature: 'sig_1', step: 0 }]);
    expect(payload.parts).toEqual([{ type: 'text', text: '正文', step: 0 }]);
  });

  it('跨响应分组：思考块按 step 各自归组', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '第一轮思考' });
    builder.appendText('第一轮正文');
    builder.pushTool('call_1', 'read', { path: 'a' });
    builder.markStepBoundary();
    builder.appendReasoning({ text: '第二轮思考', signature: 'sig_2' });
    builder.appendText('第二轮正文');
    const payload = parse(builder.serialize());
    expect(payload.reasoning?.map((block) => block.step)).toEqual([0, 1]);
    expect(payload.reasoning?.[1]?.signature).toBe('sig_2');
  });

  it('孤立签名（无前置思考块）不新起空块', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '', signature: 'sig_orphan' });
    builder.appendText('正文');
    expect(parse(builder.serialize()).reasoning).toBeUndefined();
  });

  it('无思考内容 → 载荷不含 reasoning 字段', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendText('仅正文');
    expect(parse(builder.serialize()).reasoning).toBeUndefined();
  });

  it('serialize 将 reasoning 置于 parts 之后（尾部截断优先丢思考）', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '思考' });
    builder.appendText('正文');
    const raw = builder.serialize();
    expect(raw.indexOf('"reasoning"')).toBeGreaterThan(raw.indexOf('"parts"'));
  });

  it('脱敏思考独立成块：正文为空携带密文，不与普通思考混块', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '普通思考', signature: 'sig_plain' });
    builder.appendReasoning({ text: '', redactedData: 'redacted_blob' });
    builder.appendText('正文');
    const payload = parse(builder.serialize());
    expect(payload.reasoning).toEqual([
      { text: '普通思考', signature: 'sig_plain', step: 0 },
      { text: '', redactedData: 'redacted_blob', step: 0 },
    ]);
  });

  it('孤立脱敏思考（无前置普通思考）也独立落库', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '', redactedData: 'redacted_only', model: 'claude-sonnet-4-7' });
    builder.appendText('正文');
    const payload = parse(builder.serialize());
    expect(payload.reasoning).toEqual([
      { text: '', redactedData: 'redacted_only', model: 'claude-sonnet-4-7', step: 0 },
    ]);
  });

  it('签名与签发模型一并落块（跨模型回放剔除依据）', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '思考', signature: 'sig_m', model: 'claude-sonnet-4-7' });
    builder.appendText('正文');
    const payload = parse(builder.serialize());
    expect(payload.reasoning).toEqual([
      { text: '思考', signature: 'sig_m', model: 'claude-sonnet-4-7', step: 0 },
    ]);
  });

  it('空文本签名携带到达时同步刷新签发模型', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '首段', model: 'claude-a' });
    builder.appendReasoning({ text: '', signature: 'sig_2', model: 'claude-b' });
    builder.appendText('正文');
    const payload = parse(builder.serialize());
    expect(payload.reasoning?.[0]?.signature).toBe('sig_2');
    expect(payload.reasoning?.[0]?.model).toBe('claude-b');
  });
});

describe('思考块封块规则（签名/脱敏后另起新块）', () => {
  it('封块后到达的正文另起新块（防签名与内容失配 400）', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '已签思考', signature: 'sig_1' });
    builder.appendReasoning({ text: '封块后正文' });
    builder.appendText('正文');
    const payload = parse(builder.serialize());
    expect(payload.reasoning).toEqual([
      { text: '已签思考', signature: 'sig_1', step: 0 },
      { text: '封块后正文', step: 0 },
    ]);
  });

  it('封块后异签另起空文本签名块', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '思考A', signature: 'sig_a' });
    builder.appendReasoning({ text: '', signature: 'sig_b' });
    builder.appendText('正文');
    const payload = parse(builder.serialize());
    expect(payload.reasoning).toEqual([
      { text: '思考A', signature: 'sig_a', step: 0 },
      { text: '', signature: 'sig_b', step: 0 },
    ]);
  });

  it('同签幂等：重复到达不另起块', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '思考', signature: 'sig_x' });
    builder.appendReasoning({ text: '', signature: 'sig_x' });
    builder.appendText('正文');
    const payload = parse(builder.serialize());
    expect(payload.reasoning).toHaveLength(1);
    expect(payload.reasoning?.[0]?.signature).toBe('sig_x');
  });

  it('脱敏块不挂签名：签名另起新块（防空正文 thinking 块 400）', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '', redactedData: 'red_blob' });
    builder.appendReasoning({ text: '', signature: 'sig_1' });
    builder.appendText('正文');
    const payload = parse(builder.serialize());
    expect(payload.reasoning).toEqual([
      { text: '', redactedData: 'red_blob', step: 0 },
      { text: '', signature: 'sig_1', step: 0 },
    ]);
  });

  it('脱敏块后到达的正文另起新块', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '', redactedData: 'red_blob' });
    builder.appendReasoning({ text: '后续正文' });
    builder.appendText('正文');
    const payload = parse(builder.serialize());
    expect(payload.reasoning).toEqual([
      { text: '', redactedData: 'red_blob', step: 0 },
      { text: '后续正文', step: 0 },
    ]);
  });

  it('封块规则下的回放：多块同 step 各成独立 reasoning part', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '已签思考', signature: 'sig_1' });
    builder.appendReasoning({ text: '封块后正文' });
    builder.appendText('正文');
    const parts = contentOfAll(builder.serialize());
    const assistantParts = parts[0]!;
    expect(assistantParts[0]).toEqual({
      type: 'reasoning',
      text: '已签思考',
      providerOptions: { anthropic: { signature: 'sig_1' } },
    });
    expect(assistantParts[1]).toEqual({ type: 'reasoning', text: '封块后正文' });
    expect(assistantParts[2]).toEqual({ type: 'text', text: '正文' });
  });
});

describe('stripReasoningIntegrityFromPayloadJson（读取出口净化）', () => {
  it('含签名与脱敏密文 → 出口剥除完整性字段，正文与结构保留', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '签块思考', signature: 'sig_out', model: 'claude-a' });
    builder.appendReasoning({ text: '', redactedData: 'red_out' });
    builder.appendText('正文');
    const raw = builder.serialize();
    expect(raw).toContain('"signature"');
    const out = stripReasoningIntegrityFromPayloadJson(raw);
    expect(out).not.toContain('sig_out');
    expect(out).not.toContain('red_out');
    expect(out).not.toContain('"signature"');
    expect(out).not.toContain('"redactedData"');
    // info 净化后仍可解析：正文/step/结构完整（渲染侧仅需这些）
    const payload = parseAgentAssistantPayload(out);
    expect(payload).not.toBeNull();
    expect(payload?.reasoning).toEqual([
      { text: '签块思考', model: 'claude-a', step: 0 },
      { text: '', step: 0 },
    ]);
    expect(payload?.parts).toEqual([{ type: 'text', text: '正文', step: 0 }]);
  });

  it('无 reasoning 字段的载荷 → 原样返回（零解析）', () => {
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'text', text: '普通消息' }],
    });
    expect(stripReasoningIntegrityFromPayloadJson(raw)).toBe(raw);
  });

  it('reasoning 无完整性字段 → 原样返回', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '纯正文思考' });
    builder.appendText('正文');
    const raw = builder.serialize();
    expect(stripReasoningIntegrityFromPayloadJson(raw)).toBe(raw);
  });

  it('非结构化字符串 → 原样返回', () => {
    expect(stripReasoningIntegrityFromPayloadJson('普通文本消息')).toBe('普通文本消息');
  });
});

describe('parseAgentAssistantPayload（旧载荷兼容）', () => {
  it('无 reasoning 字段 → 正常解析', () => {
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'text', text: 'a' }],
    });
    expect(parse(raw).parts).toHaveLength(1);
    expect(parse(raw).reasoning).toBeUndefined();
  });

  it('reasoning 非数组 → 只删思考键，载荷保留', () => {
    const raw = JSON.stringify({ _asyncAssistant: 1, v: 1, parts: [], reasoning: 'oops' });
    const payload = parseAgentAssistantPayload(raw);
    expect(payload).not.toBeNull();
    expect(payload?.reasoning).toBeUndefined();
  });

  it('reasoning 块全部畸形 → 只删思考键，载荷保留', () => {
    const raw = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'text', text: '正文' }],
      reasoning: [{ text: 1 }, { text: 'a', signature: 2 }],
    });
    const payload = parseAgentAssistantPayload(raw);
    expect(payload).not.toBeNull();
    expect(payload?.parts).toHaveLength(1);
    expect(payload?.reasoning).toBeUndefined();
  });

  it('reasoning 块部分畸形 → 急救保留合法块，坏块丢弃', () => {
    // info 单条畸形不连坐整个载荷：坏思考数据只丢自身，正文/工具/待办照常保留
    const raw = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'text', text: '正文' }],
      reasoning: [{ text: '合法思考', signature: 'sig_ok', step: 0 }, { text: 999 }],
    });
    const payload = parseAgentAssistantPayload(raw);
    expect(payload).not.toBeNull();
    expect(payload?.reasoning).toEqual([{ text: '合法思考', signature: 'sig_ok', step: 0 }]);
  });
});

describe('多轮响应隔离（辅助轮不得并入上一轮）', () => {
  it('两轮模型响应各成一块，签名互不覆盖', () => {
    // info 辅助轮（恢复/续写/折入）必须先 markStepBoundary：
    // info 否则本轮思考会并入上一轮块并覆盖其签名 → 回传时签名失配被 provider 拒绝
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '主轮思考', signature: 'sig_main' });
    builder.appendText('主轮正文');
    builder.markStepBoundary();
    builder.appendReasoning({ text: '辅助轮思考', signature: 'sig_aux' });
    builder.appendText('辅助轮正文');
    const payload = parse(builder.serialize());
    expect(payload.reasoning).toHaveLength(2);
    expect(payload.reasoning?.[0]?.signature).toBe('sig_main');
    expect(payload.reasoning?.[1]?.signature).toBe('sig_aux');
    expect(payload.reasoning?.[1]?.text).toBe('辅助轮思考');
  });
});

describe('思考块落库预算', () => {
  it('无工具轮次的超长思考被截断且丢弃签名', () => {
    // info 截断正文后签名必然失配，必须一并丢弃：否则会带着失配签名回传导致 provider 拒绝
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '长'.repeat(REASONING_BLOCK_MAX_CHARS + 100), signature: 'sig_long' });
    builder.appendText('正文');
    const payload = parse(builder.serialize());
    expect(payload.reasoning?.[0]?.text.length).toBe(REASONING_BLOCK_MAX_CHARS);
    expect(payload.reasoning?.[0]?.signature).toBeUndefined();
  });

  it('含工具调用的轮次思考原样保留（provider 要求工具块前置思考块）', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '长'.repeat(REASONING_BLOCK_MAX_CHARS + 100), signature: 'sig_tool' });
    builder.pushTool('call_1', 'read', { path: 'a' });
    const payload = parse(builder.serialize());
    expect(payload.reasoning?.[0]?.text.length).toBe(REASONING_BLOCK_MAX_CHARS + 100);
    expect(payload.reasoning?.[0]?.signature).toBe('sig_tool');
  });

  it('总量超限时保留最新的无工具轮次思考', () => {
    const builder = createStructuredTurnBuilder();
    for (let i = 0; i < 6; i += 1) {
      builder.appendReasoning({ text: 'x'.repeat(REASONING_BLOCK_MAX_CHARS) });
      builder.markStepBoundary();
    }
    const payload = parse(builder.serialize());
    const total = (payload.reasoning ?? []).reduce((sum, b) => sum + b.text.length, 0);
    expect(total).toBeLessThanOrEqual(REASONING_TOTAL_MAX_CHARS);
    expect(payload.reasoning?.length).toBeGreaterThan(0);
  });

  it('签名槽超限（Responses 思考密文）→ 丢槽保正文', () => {
    // info 密文槽可达数十 KB，超限丢弃后回放端跳过该思考块（合法降级），防落库载荷被撑爆
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '正文思考', signature: 's'.repeat(REASONING_SIGNATURE_MAX_CHARS + 1) });
    builder.appendText('正文');
    const payload = parse(builder.serialize());
    expect(payload.reasoning?.[0]?.text).toBe('正文思考');
    expect(payload.reasoning?.[0]?.signature).toBeUndefined();
  });

  it('总量淘汰只跳过超限的无工具块，不连坐更旧的工具轮思考块', () => {
    // info 稳定前缀不变量：工具轮思考块签名覆盖原文且 provider 要求工具块前置思考块，
    // info 必须原样保留；淘汰越过某个超限无工具块时不得退出循环丢弃更旧的工具轮块
    // info（历史思考块被连坐丢弃会令轮内已发送前缀与跨轮回放前缀分叉，缓存自该处起持续 miss）
    const builder = createStructuredTurnBuilder();
    // info step0 工具轮 16k + step1 无工具轮 16k + step2 工具轮 50k + step3 无工具终轮 16k = 98k > 64k 总量预算
    builder.appendReasoning({ text: 'a'.repeat(REASONING_BLOCK_MAX_CHARS), signature: 'sig_a' });
    builder.pushTool('call_0', 'read', { path: 'a' });
    builder.markStepBoundary();
    builder.appendReasoning({ text: 'b'.repeat(REASONING_BLOCK_MAX_CHARS) });
    builder.markStepBoundary();
    builder.appendReasoning({ text: 'c'.repeat(50_000), signature: 'sig_c' });
    builder.pushTool('call_2', 'read', { path: 'c' });
    builder.markStepBoundary();
    builder.appendReasoning({ text: 'd'.repeat(REASONING_BLOCK_MAX_CHARS) });
    const payload = parse(builder.serialize());
    const blocks = payload.reasoning ?? [];
    // info 超预算的无工具块（step1/b）被淘汰
    expect(blocks.some((block) => block.text.startsWith('b'))).toBe(false);
    // info 更旧的工具轮块（step0/a）不得被连坐丢弃
    const toolBlockA = blocks.find((block) => block.text.startsWith('a'));
    expect(toolBlockA).toBeDefined();
    expect(toolBlockA?.signature).toBe('sig_a');
    // info 较新的工具轮块与终轮块保留
    expect(blocks.some((block) => block.text.startsWith('c'))).toBe(true);
    expect(blocks.some((block) => block.text.startsWith('d'))).toBe(true);
  });
});

describe('载荷改写（思考块不得丢失）', () => {
  it('budgetToolResults 裁剪工具结果后仍保留 reasoning 字段', () => {
    // info 历史裁剪/预算路径会重新序列化载荷：思考块一旦丢失，
    // info thinking 模式下该轮 assistant 消息将缺失 reasoning_content → provider 直接 400
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '思考原文', signature: 'sig_keep' });
    builder.appendText('正文');
    builder.pushTool('call_1', 'read', { path: 'a' });
    const payload = parse(builder.serialize());
    const budgeted = budgetToolResults(payload, 10);
    expect(budgeted.reasoning).toEqual([{ text: '思考原文', signature: 'sig_keep', step: 0 }]);
    expect(parse(stringifyAgentAssistantPayload(budgeted)).reasoning).toHaveLength(1);
  });
});

describe('buildAssistantModelMessages（思考回放）', () => {
  it('思考块置于正文之前并携带 Anthropic 签名', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '思考原文', signature: 'sig_abc' });
    builder.appendText('正文');
    const parts = contentOfFirst(builder.serialize());
    expect(parts[0]).toEqual({
      type: 'reasoning',
      text: '思考原文',
      providerOptions: { anthropic: { signature: 'sig_abc' } },
    });
    expect(parts[1]).toEqual({ type: 'text', text: '正文' });
  });

  it('无签名的思考块 → 不带 providerOptions', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '思考原文' });
    builder.appendText('正文');
    expect(contentOfFirst(builder.serialize())[0]).toEqual({
      type: 'reasoning',
      text: '思考原文',
    });
  });

  it('脱敏思考块 → 回放为 anthropic.redactedData（SDK 转为 redacted_thinking 块）', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '', redactedData: 'redacted_blob' });
    builder.appendText('正文');
    expect(contentOfFirst(builder.serialize())[0]).toEqual({
      type: 'reasoning',
      text: '',
      providerOptions: { anthropic: { redactedData: 'redacted_blob' } },
    });
  });

  it('带签发模型的签名块 → 回放 part 携带 yuna 发送前门戳记', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '思考原文', signature: 'sig_abc', model: 'claude-opus-4-7' });
    builder.appendText('正文');
    expect(contentOfFirst(builder.serialize())[0]).toEqual({
      type: 'reasoning',
      text: '思考原文',
      providerOptions: {
        anthropic: { signature: 'sig_abc' },
        yuna: { issuingModel: 'claude-opus-4-7' },
      },
    });
  });

  it('旧载荷（无 reasoning）→ 回放内容保持原样', () => {
    const raw = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'text', text: '旧正文' }],
    });
    expect(contentOfFirst(raw)).toEqual([{ type: 'text', text: '旧正文' }]);
  });

  it('多响应：思考按 step 归入对应 assistant 消息', () => {
    const builder = createStructuredTurnBuilder();
    builder.appendReasoning({ text: '第一轮思考' });
    builder.appendText('第一轮正文');
    builder.pushTool('call_1', 'read', { path: 'a' });
    builder.markStepBoundary();
    builder.appendReasoning({ text: '第二轮思考' });
    builder.appendText('第二轮正文');
    const contents = contentOfAll(builder.serialize());
    // info 序列：assistant(第一轮) → tool → assistant(第二轮)
    expect(contents[0]?.[0]).toEqual({ type: 'reasoning', text: '第一轮思考' });
    expect(contents[2]?.[0]).toEqual({ type: 'reasoning', text: '第二轮思考' });
    expect(contents[2]?.[1]).toEqual({ type: 'text', text: '第二轮正文' });
  });
});
