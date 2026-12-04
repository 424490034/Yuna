// info 容错 JSON 解析纯模块测试：合法 JSON、包裹说明文字、尾逗号、截断修复与非法输入

import { parseJsonWithRepair } from '../jsonParse';

describe('parseJsonWithRepair — 合法 JSON', () => {
  it('纯对象按原生行为解析', () => {
    const result = parseJsonWithRepair<{ mcpServers: Record<string, unknown> }>(
      '{"mcpServers": {"a": {"command": "node"}}}'
    );
    expect(result.mcpServers).toEqual({ a: { command: 'node' } });
  });

  it('纯数组按原生行为解析', () => {
    const result = parseJsonWithRepair<number[]>('[1, 2, 3]');
    expect(result).toEqual([1, 2, 3]);
  });

  it('保留原生标量解析行为（字符串/数字/布尔/null）', () => {
    expect(parseJsonWithRepair<string>('"hello"')).toBe('hello');
    expect(parseJsonWithRepair<number>('42')).toBe(42);
    expect(parseJsonWithRepair<boolean>('true')).toBe(true);
    expect(parseJsonWithRepair<null>('null')).toBeNull();
  });

  it('字符串内的花括号与逗号不被误处理', () => {
    const result = parseJsonWithRepair<{ text: string }>('{"text": "a, b} c]"}');
    expect(result.text).toBe('a, b} c]');
  });
});

describe('parseJsonWithRepair — 包裹与说明文字', () => {
  it('去除开头 BOM 后解析', () => {
    const result = parseJsonWithRepair<{ a: number }>('\uFEFF{"a": 1}');
    expect(result).toEqual({ a: 1 });
  });

  it('解析 Markdown 代码块包裹的 JSON', () => {
    const text = ['```json', '{"a": 1}', '```'].join('\n');
    expect(parseJsonWithRepair<{ a: number }>(text)).toEqual({ a: 1 });
  });

  it('忽略前置与后置说明文字', () => {
    const text = '这是配置：\n{"a": 1}\n以上为配置，请确认。';
    expect(parseJsonWithRepair<{ a: number }>(text)).toEqual({ a: 1 });
  });

  it('说明文字中先出现方括号时仍能定位到真正的 JSON', () => {
    const text = '参见 [文档]：{"a": 1}';
    expect(parseJsonWithRepair<{ a: number }>(text)).toEqual({ a: 1 });
  });
});

describe('parseJsonWithRepair — 尾逗号修复', () => {
  it('修复对象尾逗号', () => {
    expect(parseJsonWithRepair<{ a: number }>('{"a": 1,}')).toEqual({ a: 1 });
  });

  it('修复数组尾逗号', () => {
    expect(parseJsonWithRepair<number[]>('[1, 2, 3,]')).toEqual([1, 2, 3]);
  });

  it('修复嵌套结构中的尾逗号', () => {
    const text = '{"mcpServers": {"a": {"command": "node",},},}';
    const result = parseJsonWithRepair<{ mcpServers: { a: { command: string } } }>(text);
    expect(result.mcpServers.a.command).toBe('node');
  });

  it('尾逗号位于字符串内时保持原样', () => {
    expect(parseJsonWithRepair<{ text: string }>('{"text": "value,}"}')).toEqual({ text: 'value,}' });
  });
});

describe('parseJsonWithRepair — 截断修复', () => {
  it('补齐截断对象缺失的闭括号', () => {
    expect(parseJsonWithRepair<{ a: number }>('{"a": 1')).toEqual({ a: 1 });
  });

  it('补齐多层嵌套对象缺失的闭括号', () => {
    const text = '{"outer": {"inner": {"value": 1';
    expect(parseJsonWithRepair<{ outer: { inner: { value: number } } }>(text)).toEqual({
      outer: { inner: { value: 1 } },
    });
  });

  it('补齐截断数组缺失的闭括号', () => {
    expect(parseJsonWithRepair<number[]>('[1, 2')).toEqual([1, 2]);
  });

  it('截断的尾逗号与闭括号同时修复', () => {
    expect(parseJsonWithRepair<{ a: number }>('{"a": 1,')).toEqual({ a: 1 });
  });
});

describe('parseJsonWithRepair — 非法输入', () => {
  it('无法修复时抛出带说明的可读错误', () => {
    expect(() => parseJsonWithRepair('{ not-json')).toThrow(/JSON 解析失败/);
  });

  it('空字符串抛出可读错误', () => {
    expect(() => parseJsonWithRepair('   ')).toThrow(/JSON 解析失败/);
  });

  it('完全没有对象或数组时抛出可读错误', () => {
    expect(() => parseJsonWithRepair('plain text')).toThrow(/JSON 解析失败/);
  });
});
