/**
 * @jest-environment node
 */
// info mcpTimeoutCore 单元测试
// info 覆盖：超时解析分层（env/配置/默认/关闭）、错误分类（取消优先）、错误消息前缀

import {
  buildMcpToolErrorMessage,
  classifyMcpToolError,
  DEFAULT_MCP_TOOL_TIMEOUT_MS,
  resolveMcpToolTimeoutMs,
} from '../mcpTimeoutCore';

describe('resolveMcpToolTimeoutMs 超时解析分层', () => {
  it('默认 60s', () => {
    expect(resolveMcpToolTimeoutMs(undefined, '')).toBe(DEFAULT_MCP_TOOL_TIMEOUT_MS);
    expect(DEFAULT_MCP_TOOL_TIMEOUT_MS).toBe(60_000);
  });

  it('env 优先于配置', () => {
    expect(resolveMcpToolTimeoutMs(120_000, '5000')).toBe(5000);
  });

  it('env 0 显式关闭（0 优先于配置）', () => {
    expect(resolveMcpToolTimeoutMs(120_000, '0')).toBe(0);
  });

  it('配置 0 关闭超时', () => {
    expect(resolveMcpToolTimeoutMs(0, '')).toBe(0);
  });

  it('非法 env 回落配置', () => {
    expect(resolveMcpToolTimeoutMs(30_000, 'abc')).toBe(30_000);
  });

  it('负数 env 回落配置（不允许负超时）', () => {
    expect(resolveMcpToolTimeoutMs(30_000, '-1')).toBe(30_000);
  });

  it('env 空白回落配置', () => {
    expect(resolveMcpToolTimeoutMs(45_000, '   ')).toBe(45_000);
  });
});

describe('classifyMcpToolError 错误分类', () => {
  it('调用方已中止 → caller-abort（最可靠信号优先）', () => {
    expect(classifyMcpToolError(new Error('Timeout exceeded'), true)).toBe('caller-abort');
  });

  it('AbortError 名称 → caller-abort', () => {
    const e = new DOMException('Aborted', 'AbortError');
    expect(classifyMcpToolError(e, false)).toBe('caller-abort');
  });

  it('超时文案 → timeout', () => {
    expect(classifyMcpToolError(new Error('MCP error -32001: Timeout exceeded when calling tool'), false)).toBe(
      'timeout',
    );
  });

  it('中文超时文案 → timeout', () => {
    expect(classifyMcpToolError(new Error('连接超时 60000ms'), false)).toBe('timeout');
  });

  it('取消文案 → caller-abort', () => {
    expect(classifyMcpToolError(new Error('请求被用户取消'), false)).toBe('caller-abort');
  });

  it('普通错误 → other', () => {
    expect(classifyMcpToolError(new Error('tool crashed'), false)).toBe('other');
  });
});

describe('buildMcpToolErrorMessage 错误消息前缀', () => {
  it('超时消息含上限值与工具名', () => {
    const msg = buildMcpToolErrorMessage('timeout', 60_000, 'search', 'Timeout exceeded');
    expect(msg).toContain('超时');
    expect(msg).toContain('60000ms');
    expect(msg).toContain('search');
    expect(msg).toContain('Timeout exceeded');
  });

  it('取消消息含工具名', () => {
    const msg = buildMcpToolErrorMessage('caller-abort', 60_000, 'fetch', 'Aborted');
    expect(msg).toContain('取消');
    expect(msg).toContain('fetch');
  });

  it('其他错误原样返回', () => {
    expect(buildMcpToolErrorMessage('other', 60_000, 'x', 'boom')).toBe('boom');
  });
});
