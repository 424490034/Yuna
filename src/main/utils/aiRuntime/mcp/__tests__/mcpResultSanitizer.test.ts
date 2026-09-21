/**
 * @jest-environment node
 */
// info MCP 工具结果消毒器单元测试
// info 覆盖：类型规整 / 空内容兜底 / 超长截断 / 消毒自身抛错兜底

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  MCP_EMPTY_TOOL_RESULT_TEXT,
  MCP_SANITIZER_FAILURE_TEXT,
  sanitizeMcpToolResult,
} from '../mcpResultSanitizer';

// info 测试用的 512KB 超长字符串（消毒上限 512 * 1024）
const OVER_LIMIT_LENGTH = 512 * 1024 + 1;

describe('sanitizeMcpToolResult', () => {
  describe('类型规整', () => {
    // info 非空字符串直接透传
    it('string 原样返回', () => {
      expect(sanitizeMcpToolResult(() => 'hello world')).toBe('hello world');
    });

    // info number 转 String
    it('number 转为字符串', () => {
      expect(sanitizeMcpToolResult(() => 42)).toBe('42');
    });

    // info boolean 转 String
    it('boolean 转为字符串', () => {
      expect(sanitizeMcpToolResult(() => true)).toBe('true');
    });

    // info 对象 JSON 化
    it('对象转为 JSON 字符串', () => {
      expect(sanitizeMcpToolResult(() => ({ a: 1 }))).toBe('{"a":1}');
    });

    // info 数组 JSON 化
    it('数组转为 JSON 字符串', () => {
      expect(sanitizeMcpToolResult(() => [1, 'x'])).toBe('[1,"x"]');
    });
  });

  describe('空内容兜底', () => {
    // info null → 兜底文案（Anthropic 拒绝空内容 error 块）
    it('null 返回兜底文案', () => {
      expect(sanitizeMcpToolResult(() => null)).toBe(
        MCP_EMPTY_TOOL_RESULT_TEXT,
      );
    });

    // info undefined → 兜底文案
    it('undefined 返回兜底文案', () => {
      expect(sanitizeMcpToolResult(() => undefined)).toBe(
        MCP_EMPTY_TOOL_RESULT_TEXT,
      );
    });

    // info 空字符串 → 兜底文案
    it('空字符串返回兜底文案', () => {
      expect(sanitizeMcpToolResult(() => '')).toBe(
        MCP_EMPTY_TOOL_RESULT_TEXT,
      );
    });

    // info 纯空白字符串 → 兜底文案
    it('纯空白字符串返回兜底文案', () => {
      expect(sanitizeMcpToolResult(() => '   \n\t ')).toBe(
        MCP_EMPTY_TOOL_RESULT_TEXT,
      );
    });

    // info 空数组 JSON 化产物 '[]' 非空 → 透传保留结构信息
    it('空数组透传 JSON 化结果', () => {
      expect(sanitizeMcpToolResult(() => [])).toBe('[]');
    });
  });

  describe('超长截断', () => {
    // info 超过 512KB 截断并附截断标注，总长不超上限且必短于原文
    it('超长字符串截断并附标注', () => {
      const longText = 'x'.repeat(OVER_LIMIT_LENGTH);
      const result = sanitizeMcpToolResult(() => longText);
      expect(result.length).toBeLessThan(longText.length);
      expect(result.length).toBeLessThanOrEqual(512 * 1024);
      expect(result.startsWith('x')).toBe(true);
      expect(result).toContain('MCP tool result truncated');
      expect(result).toContain(String(longText.length));
    });

    // info 未超长不截断
    it('未超长字符串不截断', () => {
      const text = 'y'.repeat(512 * 1024);
      expect(sanitizeMcpToolResult(() => text)).toBe(text);
    });
  });

  describe('消毒自身抛错兜底', () => {
    // info produce 抛错 → 错误文案兜底，绝不向上抛
    it('produce 抛错返回错误文案', () => {
      expect(() =>
        sanitizeMcpToolResult(() => {
          throw new Error('boom');
        }),
      ).not.toThrow();
      expect(
        sanitizeMcpToolResult(() => {
          throw new Error('boom');
        }),
      ).toBe(MCP_SANITIZER_FAILURE_TEXT);
    });

    // info 循环引用 JSON 化失败（对象分支抛错）→ 错误文案兜底
    it('循环引用对象返回错误文案', () => {
      const circular: Record<string, unknown> = {};
      circular.self = circular;
      expect(sanitizeMcpToolResult(() => circular)).toBe(
        MCP_SANITIZER_FAILURE_TEXT,
      );
    });

    // info produce 抛错时记录 warn 日志便于排障
    it('produce 抛错时记录 warn 日志', () => {
      const { aiLogger } = jest.requireMock('../../../logger') as {
        aiLogger: { warn: jest.Mock };
      };
      aiLogger.warn.mockClear();
      sanitizeMcpToolResult(() => {
        throw new Error('boom');
      });
      expect(aiLogger.warn).toHaveBeenCalledTimes(1);
      expect(String(aiLogger.warn.mock.calls[0][0])).toContain('boom');
    });
  });

  describe('正常路径行为不变', () => {
    // info 正常摘要文本透传不变形（模拟 mcpResultToTextSummary 正常输出）
    it('正常摘要文本原样透传', () => {
      const summary = 'file content line1\nline2';
      expect(sanitizeMcpToolResult(() => summary)).toBe(summary);
    });

    // info 带首尾空白的文本保留原样（仅空串兜底，不做 trim 改写）
    it('带首尾空白的文本保留原样', () => {
      const summary = '  padded content  \n';
      expect(sanitizeMcpToolResult(() => summary)).toBe(summary);
    });
  });
});
