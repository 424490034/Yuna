// info 能力工具结果转译测试：文本块、图片块、结构化明细与非法输入兜底

import { toCapabilityToolResult } from '../capabilityToolTypes';

describe('toCapabilityToolResult', () => {
  it('文本块原样透传', () => {
    const result = toCapabilityToolResult({
      content: [{ type: 'text', text: 'hello' }],
    });
    expect(result.content).toEqual([{ type: 'text', text: 'hello' }]);
  });

  it('图片块带默认 mimeType', () => {
    const result = toCapabilityToolResult({
      content: [{ type: 'image', data: 'BASE64' }],
    });
    expect(result.content).toEqual([
      { type: 'image', data: 'BASE64', mimeType: 'image/png' },
    ]);
  });

  it('图片块保留既有 mimeType', () => {
    const result = toCapabilityToolResult({
      content: [{ type: 'image', data: 'B', mimeType: 'image/jpeg' }],
    });
    expect(result.content[0]).toEqual({ type: 'image', data: 'B', mimeType: 'image/jpeg' });
  });

  it('结构化明细序列化为文本块', () => {
    const result = toCapabilityToolResult({ details: { url: 'https://x' } });
    expect(result.content).toEqual([{ type: 'text', text: '{\n  "url": "https://x"\n}' }]);
    expect(result.details).toEqual({ url: 'https://x' });
  });

  it('未知块类型被丢弃且不抛错', () => {
    const result = toCapabilityToolResult({
      content: [{ type: 'thinking', text: 'x' } as never],
    });
    expect(result.content).toEqual([]);
  });

  it('空入参返回空内容且不抛错', () => {
    expect(toCapabilityToolResult(undefined).content).toEqual([]);
  });

  it('错误标记透传', () => {
    const result = toCapabilityToolResult({ isError: true });
    expect(result.isError).toBe(true);
  });

  it('空图片数据被丢弃', () => {
    const result = toCapabilityToolResult({
      content: [{ type: 'image', data: '' }],
    });
    expect(result.content).toEqual([]);
  });
});
