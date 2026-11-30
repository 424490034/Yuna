import { DEFAULT_EVAL_OUTPUT_LIMITS, capEvalText } from '../evalOutputCapCore';
import { formatEvalValue } from '../evalValueFormatCore';
import { buildEvalJsonView, capEvalViews } from '../evalViewCore';
import type { EvalOutputLimits, EvalViewEntry } from '../evalTypes';

// 构造自定义输出上限，未提供的字段回落到默认值
function limitsOf(overrides: Partial<EvalOutputLimits>): EvalOutputLimits {
  return { ...DEFAULT_EVAL_OUTPUT_LIMITS, ...overrides };
}

// 构造一个 JSON 视图条目
function makeView(index: number): EvalViewEntry {
  return { text: `row-${index}`, view: { kind: 'json', value: { index } } };
}

describe('eval 输出窗口四类上限', () => {
  it('默认口径为 50KiB 字节 / 3000 行 / 16 视图 / 单视图 32KiB', () => {
    expect(DEFAULT_EVAL_OUTPUT_LIMITS.maxBytes).toBe(50 * 1024);
    expect(DEFAULT_EVAL_OUTPUT_LIMITS.maxLines).toBe(3000);
    expect(DEFAULT_EVAL_OUTPUT_LIMITS.maxViews).toBe(16);
    expect(DEFAULT_EVAL_OUTPUT_LIMITS.maxViewBytes).toBe(32 * 1024);
  });

  it('字节截断保留明确提示与续读偏移', () => {
    const capped = capEvalText('x'.repeat(60 * 1024));

    expect(capped.truncated).toBe(true);
    expect(capped.text).toContain('bytes omitted');
    expect(capped.text).toContain('continue at line');
    expect(capped.nextOffset).toBeGreaterThanOrEqual(1);
    expect(Buffer.byteLength(capped.text, 'utf8')).toBeLessThanOrEqual(50 * 1024);
  });

  it('行数截断保留明确提示与下一行偏移', () => {
    const input = Array.from({ length: 3005 }, (_, index) => `row-${index}`).join('\n');
    const capped = capEvalText(input);

    expect(capped.truncated).toBe(true);
    expect(capped.text).toContain('lines omitted');
    expect(capped.nextOffset).toBe(3001);
  });
});

describe('capEvalViews', () => {
  it('视图数量超过 16 时只保留前 16 个并记录省略', () => {
    const views = Array.from({ length: 20 }, (_, index) => makeView(index));
    const result = capEvalViews(views, limitsOf({}));

    expect(result.views).toHaveLength(16);
    expect(result.omittedViews).toBe(4);
    expect(result.truncated).toBe(true);
    expect(result.markers[0]?.reason).toBe('views');
    expect(result.markers[0]?.omittedItems).toBe(4);
  });

  it('单段视图超过 32KiB 时丢弃并记录省略字节', () => {
    const bigText = 'x'.repeat(33 * 1024);
    const big: EvalViewEntry = { text: bigText, view: { kind: 'json', value: { text: bigText } } };
    const small = makeView(1);
    const result = capEvalViews([small, big], limitsOf({}));

    expect(result.views).toEqual([small]);
    expect(result.omittedViews).toBe(1);
    expect(result.omittedBytes).toBeGreaterThan(32 * 1024);
  });

  it('未超限视图原样保留且不产生标记', () => {
    const views = [makeView(1), makeView(2)];
    const result = capEvalViews(views, limitsOf({}));

    expect(result.views).toEqual(views);
    expect(result.omittedViews).toBe(0);
    expect(result.markers).toHaveLength(0);
  });
});

describe('结构化视图构造与集成', () => {
  it('数组与对象解析为 JSON 视图并保留结构', () => {
    const view = buildEvalJsonView({
      kind: 'object',
      text: '{"name":"demo","items":[1,2]}',
      maxViewBytes: DEFAULT_EVAL_OUTPUT_LIMITS.maxViewBytes,
    });

    expect(view?.view).toEqual({ kind: 'json', value: { name: 'demo', items: [1, 2] } });
  });

  it('超过单段字节上限或非结构化值时不再构造视图', () => {
    expect(
      buildEvalJsonView({
        kind: 'object',
        text: `{"text":"${'x'.repeat(33 * 1024)}"}`,
        maxViewBytes: DEFAULT_EVAL_OUTPUT_LIMITS.maxViewBytes,
      }),
    ).toBeUndefined();
    expect(
      buildEvalJsonView({
        kind: 'string',
        text: '"demo"',
        maxViewBytes: DEFAULT_EVAL_OUTPUT_LIMITS.maxViewBytes,
      }),
    ).toBeUndefined();
  });

  it('formatEvalValue 为对象输出附带 JSON 视图', () => {
    const output = formatEvalValue({ name: 'demo', items: [1, 2] });

    expect(output.kind).toBe('object');
    expect(output.views).toHaveLength(1);
    expect(output.views?.[0]?.text).toBe(output.text);
    expect(output.views?.[0]?.view).toEqual({
      kind: 'json',
      value: { name: 'demo', items: [1, 2] },
    });
  });

  it('formatEvalValue 在视图超限时丢弃视图但保留文本', () => {
    const output = formatEvalValue({ name: 'demo' }, limitsOf({ maxViews: 0 }));

    expect(output.text).toBe('{"name":"demo"}');
    expect(output.views).toBeUndefined();
    expect(output.markers.some((marker) => marker.reason === 'views')).toBe(true);
  });
});
