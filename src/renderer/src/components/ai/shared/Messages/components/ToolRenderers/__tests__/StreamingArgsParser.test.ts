// info 测试: parseStreamingArgs 应返回 null 当输入为空
// info 测试: parseStreamingArgs 应返回 null 当输入为无效 JSON
// info 测试: parseStreamingArgs 应解析完整 JSON 对象
// info 测试: parseStreamingArgs 应解析不完整的 JSON 对象（partial-json）
// info 测试: parseStreamingArgs 应返回 null 当输入为纯字符串
// info 测试: parseStreamingArgs 应返回 null 当输入为数组
// info 测试: parseStreamingArgs 应返回 null 当输入为数字

import { parseStreamingArgs } from '../StreamingArgsParser';

describe('测试 parseStreamingArgs', () => {
  // info 空字符串输入
  it('返回 null 当输入为空字符串', () => {
    expect(parseStreamingArgs('')).toBeNull();
    expect(parseStreamingArgs('  ')).toBeNull();
  });

  // info 无效 JSON
  it('为完全无效的 JSON 返回 null', () => {
    expect(parseStreamingArgs('not json')).toBeNull();
  });

  // info 部分有效 JSON（partial-json 能解析的部分）
  it('部分有效的 JSON 返回 partial-json 解析结果', () => {
    const result = parseStreamingArgs('{invalid');
    // info partial-json 对部分有效输入返回空对象，而非 null
    expect(result).toEqual({});
  });

  // info 完整 JSON 对象
  it('解析完整 JSON 对象', () => {
    const result = parseStreamingArgs('{"key": "value", "num": 42}');
    expect(result).toEqual({ key: 'value', num: 42 });
  });

  // info 不完整 JSON（partial-json 能力）
  it('解析不完整的 JSON 对象（partial-json）', () => {
    const result = parseStreamingArgs('{"key": "value", "num":');
    expect(result).not.toBeNull();
    if (result) {
      expect(result.key).toBe('value');
    }
  });

  // info 纯字符串输入
  it('返回 null 当输入为纯字符串', () => {
    expect(parseStreamingArgs('"hello"')).toBeNull();
  });

  // info 数组输入
  it('返回 null 当输入为数组', () => {
    expect(parseStreamingArgs('[1, 2, 3]')).toBeNull();
  });

  // info 数字输入
  it('返回 null 当输入为数字', () => {
    expect(parseStreamingArgs('42')).toBeNull();
  });
});