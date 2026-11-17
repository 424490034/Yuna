/**
 * @jest-environment node
 */
// info mcpResultSummaryCore 单测：structuredContent 渲染与文本块去重

import { mcpResultToTextSummary } from '../mcpResultSummaryCore';
import type { McpCallToolResponse } from '../types';

// info 构造只含文本块的结果
function makeResult(
  texts: string[],
  structuredContent?: unknown,
): McpCallToolResponse {
  return {
    content: texts.map((text) => ({ type: 'text', text })),
    ...(structuredContent !== undefined ? { structuredContent } : {}),
    isError: false,
  };
}

describe('mcpResultToTextSummary structuredContent 渲染', () => {
  it('仅返回 structuredContent 时渲染 JSON 文本', () => {
    const summary = mcpResultToTextSummary(
      makeResult([], { temperature: 21, unit: 'C' }),
    );
    expect(summary).toContain('```json');
    expect(summary).toContain('"temperature": 21');
  });

  it('文本已逐字携带 structuredContent 时不重复渲染', () => {
    const payload = { temperature: 21, unit: 'C' };
    const summary = mcpResultToTextSummary(
      makeResult([JSON.stringify(payload)], payload),
    );
    expect(summary).toBe(JSON.stringify(payload));
  });

  it('文本携带对象载荷时不渲染第二次', () => {
    const payload = { ok: true, count: 2 };
    const summary = mcpResultToTextSummary(
      makeResult([JSON.stringify(payload, null, 2)], payload),
    );
    expect(summary.replace(/\s+/g, '')).toBe(JSON.stringify(payload));
  });

  it('文本与 structuredContent 无关时两者都渲染', () => {
    const summary = mcpResultToTextSummary(
      makeResult(['调用完成'], { rows: [1, 2] }),
    );
    expect(summary).toContain('调用完成');
    expect(summary).toContain('```json');
    expect(summary).toContain('"rows"');
  });

  it('SDK 包装的标量结果在文本命中时不重复渲染', () => {
    const summary = mcpResultToTextSummary(
      makeResult(['ok'], { result: 'ok' }),
    );
    expect(summary).toBe('ok');
  });

  it('SDK 包装的 JSON 编码标量在文本命中时不重复渲染', () => {
    const marker = 'PROBE-MARKER-7f3d';
    const summary = mcpResultToTextSummary(
      makeResult([JSON.stringify(marker)], { result: marker }),
    );
    expect(summary).toBe(JSON.stringify(marker));
    expect(summary.split(marker)).toHaveLength(2);
  });

  it('SDK 包装的 JSON 编码列表逐项命中时不重复渲染', () => {
    const items = [{ marker: 'PROBE-MARKER-7f3d' }, { marker: 'PROBE-MARKER-7f3d' }];
    const summary = mcpResultToTextSummary(
      makeResult(items.map((item) => JSON.stringify(item)), { result: items }),
    );
    expect(summary.split('PROBE-MARKER-7f3d')).toHaveLength(3);
  });

  it('SDK 包装的列表结果逐项命中时不重复渲染', () => {
    const summary = mcpResultToTextSummary(
      makeResult(['alpha', 'beta'], { result: ['alpha', 'beta'] }),
    );
    expect(summary).toBe('alpha\nbeta');
  });

  it('SDK 包装的列表仅部分命中时保留完整 structuredContent', () => {
    const summary = mcpResultToTextSummary(
      makeResult(['alpha'], { result: ['alpha', 'beta'] }),
    );
    expect(summary).toContain('alpha');
    expect(summary).toContain('```json');
    expect(summary).toContain('beta');
  });

  it('结构化载荷不是对象时仍可渲染', () => {
    const summary = mcpResultToTextSummary(makeResult([], ['a', 'b']));
    expect(summary).toContain('```json');
    expect(summary).toContain('"a"');
  });

  it('未知内容类型保留 JSON 占位并把 structuredContent 一并输出', () => {
    const summary = mcpResultToTextSummary({
      content: [{ type: 'audio', data: 'xxx' }],
      structuredContent: { ok: true },
      isError: false,
    } as unknown as McpCallToolResponse);
    expect(summary).toContain('"type":"audio"');
    expect(summary).toContain('"ok": true');
  });

  it('超长结果仍截断并保留标注', () => {
    const longText = 'x'.repeat(40 * 1024);
    const summary = mcpResultToTextSummary(makeResult([longText]));
    expect(summary.length).toBeLessThanOrEqual(32 * 1024 + 128);
    expect(summary).toContain('MCP 工具结果过长已截断');
  });
});
