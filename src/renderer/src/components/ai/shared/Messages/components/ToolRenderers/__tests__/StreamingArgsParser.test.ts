// info 流式参数增量解析测试
import { parseStreamingArgs } from '../StreamingArgsParser';

describe('parseStreamingArgs', () => {
  it('完整 JSON 字符串解析成功', () => {
    const result = parseStreamingArgs('{"command":"ls -la"}');
    expect(result).toEqual({ command: 'ls -la' });
  });

  it('不完整 JSON 字符串解析成功', () => {
    const result = parseStreamingArgs('{"command":"ls -l');
    expect(result).not.toBeNull();
    expect(result?.command).toBe('ls -l');
  });

  it('空字符串返回 null', () => {
    expect(parseStreamingArgs('')).toBeNull();
  });

  it('空白字符串返回 null', () => {
    expect(parseStreamingArgs('   ')).toBeNull();
  });

  it('数组 JSON 返回 null（非对象）', () => {
    expect(parseStreamingArgs('[1,2,3]')).toBeNull();
  });

  it('嵌套对象解析成功', () => {
    const result = parseStreamingArgs('{"a":{"b":1}}');
    expect(result).toEqual({ a: { b: 1 } });
  });

  it('不完整的嵌套对象解析成功', () => {
    const result = parseStreamingArgs('{"a":{"b":1');
    expect(result).not.toBeNull();
    expect(result?.a).toEqual({ b: 1 });
  });
});
