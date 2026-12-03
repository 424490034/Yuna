// info acp-error 测试：结构化错误分类（会话未找到从 data 提取/资源/认证/参数/方法/内部/超时/未知）与 retryable

import { classifyAcpError, classifyAcpStartFailure } from '../acp-error';

describe('classifyAcpError', () => {
  it('data 值命中会话未找到前缀时分类为 session_not_found 且不可重试', () => {
    const info = classifyAcpError({ code: -32002, data: { error: 'Session not found: abc' } });
    expect(info.kind).toBe('session_not_found');
    expect(info.retryable).toBe(false);
    expect(info.code).toBe(-32002);
  });

  it('data 为 JSON 字符串时同样识别会话未找到', () => {
    const info = classifyAcpError({ code: -32603, data: '{"error":"Session not found: xyz"}' });
    expect(info.kind).toBe('session_not_found');
  });

  it('-32001 码视为会话未找到', () => {
    expect(classifyAcpError({ code: -32001, message: 'stale' }).kind).toBe('session_not_found');
  });

  it('资源未找到码 -32002 且 data.uri 命中分类为 resource_not_found', () => {
    expect(classifyAcpError({ code: -32002, data: { uri: '/tmp/x' } }).kind).toBe('resource_not_found');
  });

  it('-32002 且 session/load 且无 uri 时回退为会话未找到', () => {
    expect(classifyAcpError({ code: -32002, context: 'session/load' }).kind).toBe('session_not_found');
  });

  it('认证错误分类为 auth_required 且不可重试', () => {
    const info = classifyAcpError({ code: -32000, message: 'Authentication required' });
    expect(info.kind).toBe('auth_required');
    expect(info.retryable).toBe(false);
  });

  it('保留 code 与 data', () => {
    const info = classifyAcpError({ code: -32603, message: 'boom', data: { detail: 1 } });
    expect(info.code).toBe(-32603);
    expect(info.data).toEqual({ detail: 1 });
  });

  it('标准 JSON-RPC 码映射', () => {
    expect(classifyAcpError({ code: -32700 }).kind).toBe('protocol_parse_error');
    expect(classifyAcpError({ code: -32600 }).kind).toBe('invalid_request');
    expect(classifyAcpError({ code: -32602 }).kind).toBe('invalid_params');
    expect(classifyAcpError({ code: -32601 }).kind).toBe('method_not_found');
    expect(classifyAcpError({ code: -32603 }).kind).toBe('agent_internal');
  });

  it('超时文本分类为 timeout 且可重试', () => {
    const info = classifyAcpError({ message: 'request timed out' });
    expect(info.kind).toBe('timeout');
    expect(info.retryable).toBe(true);
  });

  it('未识别错误回退 unknown 且可重试', () => {
    const info = classifyAcpError({ code: -1, message: 'weird' });
    expect(info.kind).toBe('unknown');
    expect(info.retryable).toBe(true);
  });
});

describe('classifyAcpStartFailure', () => {
  it('ENOENT / command not found 分类为 not_installed', () => {
    expect(classifyAcpStartFailure(new Error('spawn claude-agent-acp ENOENT')).kind).toBe('not_installed');
    expect(classifyAcpStartFailure(new Error('command not found: kimi')).kind).toBe('not_installed');
  });

  it('认证文本分类为 auth_required', () => {
    expect(classifyAcpStartFailure(new Error('Authentication required')).kind).toBe('auth_required');
  });

  it('超时文本分类为 timeout', () => {
    expect(classifyAcpStartFailure(new Error('initialize timeout after 150000ms')).kind).toBe('timeout');
  });

  it('未知文本回退 unknown', () => {
    expect(classifyAcpStartFailure(new Error('weird failure')).kind).toBe('unknown');
  });
});

