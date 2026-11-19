import { DEFAULT_EVAL_OUTPUT_LIMITS, capEvalText } from '../evalOutputCapCore';
import { formatEvalValue } from '../evalValueFormatCore';
import type { EvalOutputLimits } from '../evalTypes';

// 构造自定义输出上限，未提供的字段回落到默认值
function limitsOf(overrides: Partial<EvalOutputLimits>): EvalOutputLimits {
  return { ...DEFAULT_EVAL_OUTPUT_LIMITS, ...overrides };
}

// 计算文本的 UTF-8 字节数
function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

describe('capEvalText', () => {
  it('保留未超限文本且不产生截断标记', () => {
    const capped = capEvalText('alpha\nbeta', limitsOf({ maxLines: 10, maxBytes: 512 }));

    expect(capped.truncated).toBe(false);
    expect(capped.text).toBe('alpha\nbeta');
    expect(capped.markers).toHaveLength(0);
    expect(capped.originalLines).toBe(2);
    expect(capped.originalBytes).toBe(utf8Bytes('alpha\nbeta'));
  });

  it('按行数截断并追加明确标记', () => {
    const capped = capEvalText('a\nb\nc\nd\ne', limitsOf({ maxLines: 2, maxBytes: 1024 }));

    expect(capped.truncated).toBe(true);
    expect(capped.text.startsWith('a\nb')).toBe(true);
    expect(capped.text).toContain('3 lines omitted');
    expect(capped.markers[0]?.reason).toBe('lines');
    expect(capped.markers[0]?.omittedLines).toBe(3);
  });

  it('按字节数截断并保持结果不超过字节上限', () => {
    const capped = capEvalText('x'.repeat(500), limitsOf({ maxLines: 20, maxBytes: 160 }));

    expect(capped.truncated).toBe(true);
    expect(capped.text).toContain('bytes omitted');
    expect(capped.markers[0]?.reason).toBe('bytes');
    expect(utf8Bytes(capped.text)).toBeLessThanOrEqual(160);
  });

  it('在 UTF-8 字符边界截断多字节文本', () => {
    const capped = capEvalText('你'.repeat(200), limitsOf({ maxLines: 20, maxBytes: 100 }));

    expect(capped.truncated).toBe(true);
    expect(capped.text).toContain('bytes omitted');
    expect(capped.text.includes('\uFFFD')).toBe(false);
    expect(utf8Bytes(capped.text)).toBeLessThanOrEqual(100);
  });

  it('相同输入产生完全相同的截断结果', () => {
    const input = Array.from({ length: 40 }, (_, index) => `row-${index}`).join('\n');
    const first = capEvalText(input, limitsOf({ maxLines: 6, maxBytes: 120 }));
    const second = capEvalText(input, limitsOf({ maxLines: 6, maxBytes: 120 }));

    expect(first).toEqual(second);
  });
});

describe('formatEvalValue', () => {
  it('格式化基础类型', () => {
    expect(formatEvalValue(undefined).kind).toBe('undefined');
    expect(formatEvalValue(undefined).text).toBe('undefined');
    expect(formatEvalValue(null).text).toBe('null');
    expect(formatEvalValue(true).text).toBe('true');
    expect(formatEvalValue(Number.NaN).text).toBe('NaN');
    expect(formatEvalValue(Number.POSITIVE_INFINITY).text).toBe('Infinity');
    expect(formatEvalValue(-0).text).toBe('-0');
    expect(formatEvalValue(10n).text).toBe('10n');
  });

  it('顶层字符串保持原样输出', () => {
    const formatted = formatEvalValue('hello\nworld', limitsOf({ maxLines: 10 }));

    expect(formatted.kind).toBe('string');
    expect(formatted.text).toBe('hello\nworld');
  });

  it('符号与函数输出稳定可读', () => {
    expect(formatEvalValue(Symbol('demo')).kind).toBe('symbol');
    expect(formatEvalValue(Symbol('demo')).text).toBe('Symbol(demo)');

    const named = function namedDemo(): number {
      return 1;
    };
    expect(formatEvalValue(named).kind).toBe('function');
    expect(formatEvalValue(named).text).toBe('[Function namedDemo]');
  });

  it('循环引用对象不会抛错并带明确标记', () => {
    const value: Record<string, unknown> = { name: 'root' };
    value.self = value;

    const formatted = formatEvalValue(value);

    expect(formatted.kind).toBe('object');
    expect(formatted.text).toContain('[Circular]');
    expect(formatted.text).toContain('"name":"root"');
  });

  it('大数组按条目上限截断并标记省略数量', () => {
    const formatted = formatEvalValue([1, 2, 3, 4, 5], limitsOf({ maxArrayItems: 2 }));

    expect(formatted.kind).toBe('array');
    expect(formatted.truncated).toBe(true);
    expect(formatted.text).toContain('3 items omitted');
    expect(formatted.markers.some((marker) => marker.reason === 'items')).toBe(true);
  });

  it('深层对象按深度上限截断并标记', () => {
    const formatted = formatEvalValue({ a: { b: { c: { d: 1 } } } }, limitsOf({ maxDepth: 2 }));

    expect(formatted.truncated).toBe(true);
    expect(formatted.text).toContain('depth limit');
    expect(formatted.markers.some((marker) => marker.reason === 'depth')).toBe(true);
  });

  it('格式化后仍受行数与字节上限约束', () => {
    const formatted = formatEvalValue('z'.repeat(400), limitsOf({ maxLines: 1, maxBytes: 120 }));

    expect(formatted.truncated).toBe(true);
    expect(utf8Bytes(formatted.text)).toBeLessThanOrEqual(120);
  });
});
