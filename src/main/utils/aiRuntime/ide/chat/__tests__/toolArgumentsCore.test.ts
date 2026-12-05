/**
 * @jest-environment node
 */
// info toolArgumentsCore 单测：派发前参数校验语义（lenient 保留未知根键 / __parseError 永不 lenient / id 修复）
import {
  ensureUniqueToolCallIds,
  validateAgentToolArguments,
  type AgentToolArgumentSpec,
  type ToolCallPayload,
} from '../../../core/toolArgumentsCore';

/** 构造工具校验 spec */
function makeSpec(overrides: Partial<AgentToolArgumentSpec> = {}): AgentToolArgumentSpec {
  return {
    name: 'read',
    strict: true,
    requiredKeys: ['path'],
    allowedKeys: ['path', 'limit'],
    ...overrides,
  };
}

/** 构造工具调用载荷 */
function makeCall(args: unknown, overrides: Partial<ToolCallPayload> = {}): ToolCallPayload {
  return { toolCallId: 'call-1', toolName: 'read', arguments: args, ...overrides };
}

/** 品牌词正则黑名单（开源脱敏断言；OMP 用词边界避免误伤 complete 等词） */
const BRAND_PATTERNS = [
  /\bOMP\b/i,
  /oh-my-pi/i,
  /Oh My Pi/i,
  /cherry/i,
  /clawx/i,
  /omp:\/\//i,
  /~\/\.omp/i,
] as const;

/** 溯源词黑名单（开源脱敏断言） */
const TRACE_TERMS = [
  '对齐',
  '参照',
  '同步自',
  '移植自',
  '照搬',
  '摘自',
  '对标',
  '基准',
  '原版',
  '参考实现',
] as const;

/** 断言输出文本不含品牌与溯源词 */
function expectNoBrandOrTrace(text: string): void {
  for (const pattern of BRAND_PATTERNS) {
    expect(text).not.toMatch(pattern);
  }
  for (const term of TRACE_TERMS) {
    expect(text).not.toContain(term);
  }
}

describe('validateAgentToolArguments（#34 参数校验语义）', () => {
  it('严格工具：schema 违规直接抛错（不修复）', () => {
    const spec = makeSpec({ strict: true });
    expect(() =>
      validateAgentToolArguments(spec, makeCall({ path: 'a.ts', extra: 1 })),
    ).toThrow();
  });

  it('lenient 工具：schema 违规时保留未知根键返回（剥离内部哨兵）', () => {
    const spec = makeSpec({ strict: false, lenientArgValidation: true });
    const out = validateAgentToolArguments(spec, makeCall({ path: 'a.ts', extra: 1, __rawJson: 'x' }));
    expect(out).toEqual({ path: 'a.ts', extra: 1 });
  });

  it('malformed JSON（__parseError 哨兵来自 provider 解析）永不 lenient：强制抛错', () => {
    const spec = makeSpec({ strict: false, lenientArgValidation: true });
    expect(() =>
      validateAgentToolArguments(spec, makeCall({ path: 'a.ts', __parseError: 'unexpected token' }), 'parsed'),
    ).toThrow();
  });

  it('provider 流解析失败错误携带原生调用重试指引（非文本伪代码、不重复畸形载荷）', () => {
    const spec = makeSpec({ strict: false, lenientArgValidation: true });
    let message = '';
    try {
      validateAgentToolArguments(
        spec,
        makeCall({ path: 'a.ts', __parseError: 'unexpected token' }),
        'parsed',
      );
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('provider stream produced malformed arguments: unexpected token');
    expect(message).toContain('native function/tool-calling interface');
    expect(message).toContain('JSON object matching the tool schema');
    expect(message).toContain('pseudo-code');
    expect(message.toLowerCase()).toContain('do not repeat the same malformed payload');
    expectNoBrandOrTrace(message);
  });

  it('__parseError 来自模型写入载荷（payload 来源）时仅剥离不抛（lenient）', () => {
    const spec = makeSpec({ strict: false, lenientArgValidation: true });
    const out = validateAgentToolArguments(
      spec,
      makeCall({ path: 'a.ts', __parseError: 'forged' }),
      'payload',
    );
    expect(out).toEqual({ path: 'a.ts' });
  });

  it('lenient 工具非对象参数原样返回', () => {
    const spec = makeSpec({ strict: false, lenientArgValidation: true });
    expect(validateAgentToolArguments(spec, makeCall('raw-string'), 'payload')).toBe('raw-string');
  });

  it('必填键缺失抛错（strict 与 lenient 一致）', () => {
    expect(() => validateAgentToolArguments(makeSpec(), makeCall({ limit: 1 }))).toThrow();
  });
});

describe('ensureUniqueToolCallIds（#34 id 修复先于快照）', () => {
  it('重复 id 修复为唯一（追加序号后缀），首个保留原值', () => {
    const calls: ToolCallPayload[] = [
      makeCall({ path: 'a' }, { toolCallId: 'dup' }),
      makeCall({ path: 'b' }, { toolCallId: 'dup' }),
      makeCall({ path: 'c' }, { toolCallId: 'dup' }),
    ];
    const repaired = ensureUniqueToolCallIds(calls);
    expect(repaired.map((c) => c.toolCallId)).toEqual(['dup', 'dup-2', 'dup-3']);
    // info 修复先于快照：返回新数组不原地改写入参（调用方以修复集作快照真相）
    expect(calls.map((c) => c.toolCallId)).toEqual(['dup', 'dup', 'dup']);
  });

  it('与历史已消费 id 冲突时同样修复（全消费方一致语义）', () => {
    const repaired = ensureUniqueToolCallIds(
      [makeCall({ path: 'a' }, { toolCallId: 'x' })],
      new Set(['x', 'x-2']),
    );
    expect(repaired[0].toolCallId).toBe('x-3');
  });

  it('无冲突原样返回（同一引用集合）', () => {
    const calls = [makeCall({ path: 'a' }, { toolCallId: 'u1' }), makeCall({ path: 'b' }, { toolCallId: 'u2' })];
    const repaired = ensureUniqueToolCallIds(calls);
    expect(repaired.map((c) => c.toolCallId)).toEqual(['u1', 'u2']);
  });
});
