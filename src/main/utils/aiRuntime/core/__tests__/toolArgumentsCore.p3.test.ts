/**
 * @jest-environment node
 */
// info toolArgumentsCore P3 补强：尾随收尾括号容错 + 缺失/未知参数时列出期望参数
import {
  parseToolArgumentsJson,
  validateAgentToolArguments,
  type AgentToolArgumentSpec,
  type ToolCallPayload,
} from '../toolArgumentsCore';

// info 构造工具校验规格
const makeSpec = (overrides: Partial<AgentToolArgumentSpec> = {}): AgentToolArgumentSpec => ({
  name: 'read',
  strict: true,
  requiredKeys: ['path'],
  allowedKeys: ['path', 'limit'],
  ...overrides,
});

// info 构造工具调用载荷
const makeCall = (args: unknown): ToolCallPayload => ({
  toolCallId: 'call-1',
  toolName: 'read',
  arguments: args,
});

// info 取校验抛出的错误消息
const errorOf = (fn: () => unknown): string => {
  try {
    fn();
    return '';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

describe('parseToolArgumentsJson（尾随收尾括号容错）', () => {
  it('完整对象后多一个 } 可解析（{"a":1}}）', () => {
    expect(parseToolArgumentsJson('{"a":1}}')).toEqual({ a: 1 });
  });

  it('完整数组后多一个 ] 可解析（[1,2]]）', () => {
    expect(parseToolArgumentsJson('[1,2]]')).toEqual([1, 2]);
  });

  it('嵌套对象尾部多闭合一层可解析', () => {
    expect(parseToolArgumentsJson('{"a":{"b":1}}}')).toEqual({ a: { b: 1 } });
  });

  it('合法 JSON 原样解析', () => {
    expect(parseToolArgumentsJson('{"a":1}')).toEqual({ a: 1 });
  });

  it('收尾括号之外的垃圾不掩盖结构错误（抛错）', () => {
    expect(() => parseToolArgumentsJson('{"a":1}garbage')).toThrow();
  });

  it('尾随逗号不属于收尾括号容错范畴（抛错）', () => {
    expect(() => parseToolArgumentsJson('{"a":1,}')).toThrow();
  });
});

describe('validateAgentToolArguments（缺失/未知参数列出期望参数）', () => {
  it('缺失必填参数时列出全部期望参数并标注必需项', () => {
    const message = errorOf(() => validateAgentToolArguments(makeSpec(), makeCall({ limit: 1 })));
    expect(message).toContain('missing required key(s): path');
    expect(message).toContain('expected parameters: path (required), limit (optional)');
  });

  it('未知根参数时列出全部期望参数并标注必需项', () => {
    const message = errorOf(() =>
      validateAgentToolArguments(makeSpec(), makeCall({ path: 'a.ts', bogus: 1 })),
    );
    expect(message).toContain('unknown key(s): bogus');
    expect(message).toContain('expected parameters: path (required), limit (optional)');
  });

  it('无 allowedKeys 时退化为必需项清单', () => {
    const spec = makeSpec({ allowedKeys: undefined, requiredKeys: ['path'] });
    const message = errorOf(() => validateAgentToolArguments(spec, makeCall({})));
    expect(message).toContain('expected parameters: path (required)');
  });

  it('lenient 工具未知键仍放行（不抛错）', () => {
    const spec = makeSpec({ strict: false, lenientArgValidation: true });
    const out = validateAgentToolArguments(spec, makeCall({ path: 'a.ts', extra: 1 }));
    expect(out).toEqual({ path: 'a.ts', extra: 1 });
  });
});
