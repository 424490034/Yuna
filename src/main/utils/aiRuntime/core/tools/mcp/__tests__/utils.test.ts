/**
 * @jest-environment node
 */
// info MCP 工具结果格式化工具单元测试
// info 覆盖 hasMultimodalContent / mcpResultToTextSummary 全分支

import {
  hasMultimodalContent,
  mcpResultToTextSummary,
} from '../utils';
import type { McpCallToolResponse } from '../../../../mcp/types';

// info 构造一个最小可用的 McpCallToolResponse
function makeResponse(
  content: McpCallToolResponse['content'],
  isError = false,
  structuredContent?: unknown,
): McpCallToolResponse {
  return {
    content,
    isError,
    ...(structuredContent !== undefined ? { structuredContent } : {}),
  };
}

describe('mcp/utils: hasMultimodalContent', () => {
  // info 测试 1: 纯文本内容返回 false
  it('纯文本内容返回 false', () => {
    const result = makeResponse([{ type: 'text', text: 'hello' }]);
    expect(hasMultimodalContent(result)).toBe(false);
  });

  // info 测试 2: 包含图片返回 true
  it('包含图片内容返回 true', () => {
    const result = makeResponse([
      { type: 'text', text: '前缀' },
      { type: 'image', data: 'base64data', mimeType: 'image/png' },
    ]);
    expect(hasMultimodalContent(result)).toBe(true);
  });

  // info 测试 3: 包含 blob 资源返回 true
  it('包含 blob 二进制资源返回 true', () => {
    const result = makeResponse([
      {
        type: 'resource',
        resource: {
          uri: 'file:///x',
          mimeType: 'application/octet-stream',
          blob: 'base64blob',
        },
      },
    ]);
    expect(hasMultimodalContent(result)).toBe(true);
  });

  // info 测试 4: 仅 text 资源(无 blob)返回 false
  it('仅 text 资源(无 blob)返回 false', () => {
    const result = makeResponse([
      {
        type: 'resource',
        resource: { uri: 'file:///x', text: '资源文本' },
      },
    ]);
    expect(hasMultimodalContent(result)).toBe(false);
  });

  // info 测试 5: content 非数组返回 false
  it('content 非数组返回 false', () => {
    const result = { content: null, isError: false } as unknown as McpCallToolResponse;
    expect(hasMultimodalContent(result)).toBe(false);
  });

  // info 测试 6: result 为 null/undefined 时返回 false
  it('result 为 null 时返回 false', () => {
    expect(hasMultimodalContent(null as unknown as McpCallToolResponse)).toBe(false);
  });
});

describe('mcp/utils: mcpResultToTextSummary', () => {
  // info 测试 1: 纯文本内容原样输出
  it('纯文本内容原样输出', () => {
    const result = makeResponse([{ type: 'text', text: 'hello world' }]);
    expect(mcpResultToTextSummary(result)).toBe('hello world');
  });

  // info 测试 2: 多段文本用换行连接
  it('多段文本用换行连接', () => {
    const result = makeResponse([
      { type: 'text', text: 'line1' },
      { type: 'text', text: 'line2' },
    ]);
    expect(mcpResultToTextSummary(result)).toBe('line1\nline2');
  });

  // info 测试 3: 图片转为占位符描述
  it('图片转为占位符描述', () => {
    const result = makeResponse([
      { type: 'image', data: 'xxx', mimeType: 'image/jpeg' },
    ]);
    expect(mcpResultToTextSummary(result)).toBe(
      '[Image: image/jpeg, delivered to user]',
    );
  });

  // info 测试 4: 图片无 mimeType 时使用默认 image/png
  it('图片无 mimeType 时使用默认 image/png', () => {
    const result = makeResponse([
      { type: 'image', data: 'xxx', mimeType: '' },
    ]);
    expect(mcpResultToTextSummary(result)).toBe(
      '[Image: image/png, delivered to user]',
    );
  });

  // info 测试 5: blob 资源转为占位符描述
  it('blob 资源转为占位符描述', () => {
    const result = makeResponse([
      {
        type: 'resource',
        resource: {
          uri: 'file:///abc',
          mimeType: 'application/pdf',
          blob: 'base64data',
        },
      },
    ]);
    expect(mcpResultToTextSummary(result)).toBe(
      '[Resource: application/pdf, uri=file:///abc, delivered to user]',
    );
  });

  // info 测试 6: text 资源直接取文本
  it('text 资源直接取文本', () => {
    const result = makeResponse([
      {
        type: 'resource',
        resource: { uri: 'file:///abc', text: '这是资源文本' },
      },
    ]);
    expect(mcpResultToTextSummary(result)).toBe('这是资源文本');
  });

  // info 测试 7: text 资源无 text 字段时退化为 JSON
  it('text 资源无 text 字段时退化为 JSON', () => {
    const result = makeResponse([
      {
        type: 'resource',
        resource: { uri: 'file:///abc' },
      },
    ]);
    const summary = mcpResultToTextSummary(result);
    expect(summary).toContain('"uri"');
    expect(summary).toContain('file:///abc');
  });

  // info 测试 8: 未知类型退化为 JSON
  it('未知类型(如 video)退化为 JSON', () => {
    const unknownPart = { type: 'video', data: 'xxx', mimeType: 'video/mp4' };
    const result = makeResponse([unknownPart] as unknown as McpCallToolResponse['content']);
    const summary = mcpResultToTextSummary(result);
    expect(summary).toContain('"type":"video"');
  });

  // info 测试 8b: audio 是已知多模态类型，摘要为可读占位而非 JSON
  it('audio 内容输出可读摘要', () => {
    const audioPart = { type: 'audio', data: 'xxxx', mimeType: 'audio/mp3' };
    const result = makeResponse([audioPart] as unknown as McpCallToolResponse['content']);
    const summary = mcpResultToTextSummary(result);
    expect(summary).toContain('[Audio: audio/mp3');
  });

  // info 测试 9: 空 content 数组返回空字符串
  it('空 content 数组返回空字符串', () => {
    const result = makeResponse([]);
    expect(mcpResultToTextSummary(result)).toBe('');
  });

  // info 测试 10: result 为 null 时返回字符串 'null'
  it('result 异常时退化为 JSON 字符串', () => {
    expect(mcpResultToTextSummary(null as unknown as McpCallToolResponse)).toBe('null');
  });

  // info 测试 11: content 非数组时退化为 JSON
  it('content 非数组时退化为 JSON', () => {
    const result = { content: null, isError: false } as unknown as McpCallToolResponse;
    expect(mcpResultToTextSummary(result)).toContain('"isError":false');
  });

  // info 测试 12: 混合内容正确组合
  it('混合内容正确组合文本与占位符', () => {
    const result = makeResponse([
      { type: 'text', text: '开始' },
      { type: 'image', data: 'd', mimeType: 'image/png' },
      { type: 'text', text: '结束' },
    ]);
    const expected = [
      '开始',
      '[Image: image/png, delivered to user]',
      '结束',
    ].join('\n');
    expect(mcpResultToTextSummary(result)).toBe(expected);
  });

  // info 测试 13: 仅返回 structuredContent 时不能产出空文本
  it('仅返回 structuredContent 时渲染 JSON 载荷', () => {
    const result = makeResponse([], false, { rows: [1, 2] });
    const summary = mcpResultToTextSummary(result);
    expect(summary).toContain('```json');
    expect(summary).toContain('"rows"');
  });

  // info 测试 14: 文本已逐字携带 structuredContent 时不重复渲染
  it('文本已携带 structuredContent 时不重复渲染', () => {
    const payload = { ok: true, count: 2 };
    const result = makeResponse(
      [{ type: 'text', text: JSON.stringify(payload) }],
      false,
      payload,
    );
    expect(mcpResultToTextSummary(result)).toBe(JSON.stringify(payload));
  });

  // info 测试 15: SDK 包装的 JSON 编码标量已出现在文本中时去重
  it('SDK 包装的 JSON 编码标量不重复渲染', () => {
    const marker = 'PROBE-MARKER-7f3d';
    const result = makeResponse(
      [{ type: 'text', text: JSON.stringify(marker) }],
      false,
      { result: marker },
    );
    const summary = mcpResultToTextSummary(result);
    expect(summary.split(marker)).toHaveLength(2);
  });
});
