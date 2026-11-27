/**
 * MCP 错误 data 结构化脱敏测试：
 * - 按键名递归脱敏（token/key/secret/password/authorization 等复合名）；
 * - 保留对象/数组结构与安全值；
 * - 循环引用与超长 data 有界处理。
 */

import { describe, expect, it } from '@jest/globals';

import { createMCPJsonRpcError } from '../errors';
import { MCP_ERROR_DATA_MAX_CHARS, serializeMcpErrorData } from '../../mcpErrorDataSanitizeCore';

/** 解析 data JSON；缺失时抛错便于断言 */
function parseData(data: string | undefined): unknown {
  expect(data).toBeDefined();
  return JSON.parse(data as string);
}

describe('createMCPJsonRpcError data 脱敏', () => {
  it('敏感键递归替换且保留结构', () => {
    const error = createMCPJsonRpcError('http', {
      code: -32000,
      message: 'boom',
      data: {
        token: 'abc',
        nested: { password: 'p', safe: 'ok' },
        list: [{ apiKey: 'k' }, { normal: 1 }],
        authorization: 'Bearer x',
      },
    });
    expect(parseData(error.data)).toEqual({
      token: '[redacted]',
      nested: { password: '[redacted]', safe: 'ok' },
      list: [{ apiKey: '[redacted]' }, { normal: 1 }],
      authorization: '[redacted]',
    });
  });

  it('复合敏感键名（clientSecret/private_key/accessToken）命中', () => {
    const error = createMCPJsonRpcError('stdio', {
      code: -1,
      message: 'x',
      data: { clientSecret: 'a', private_key: 'b', accessToken: 'c', visible: 'd' },
    });
    expect(parseData(error.data)).toEqual({
      clientSecret: '[redacted]',
      private_key: '[redacted]',
      accessToken: '[redacted]',
      visible: 'd',
    });
  });

  it('字符串值内的凭据文本也会脱敏', () => {
    const error = createMCPJsonRpcError('http', {
      code: -1,
      message: 'x',
      data: { note: 'authorization=Bearer abc token=xyz' },
    });
    const parsed = parseData(error.data) as { note: string };
    expect(parsed.note).not.toContain('Bearer abc');
    expect(parsed.note).not.toContain('xyz');
    expect(parsed.note).toContain('[redacted]');
  });

  it('循环引用标记为 [circular]', () => {
    const circular: Record<string, unknown> = { safe: 'ok' };
    circular.self = circular;
    const error = createMCPJsonRpcError('http', { code: -1, message: 'x', data: circular });
    expect(parseData(error.data)).toEqual({ safe: 'ok', self: '[circular]' });
  });
});

describe('serializeMcpErrorData 边界', () => {
  it('超长序列化结果保留合法 JSON 预览', () => {
    const data = { body: 'x'.repeat(MCP_ERROR_DATA_MAX_CHARS + 500) };
    const serialized = serializeMcpErrorData(data, { sanitizeText: (text) => text });
    expect(serialized).toBeDefined();
    expect((serialized as string).length).toBeLessThanOrEqual(MCP_ERROR_DATA_MAX_CHARS);
    const parsed = JSON.parse(serialized as string) as { truncated?: boolean; preview?: string };
    expect(parsed.truncated).toBe(true);
    expect(typeof parsed.preview).toBe('string');
  });

  it('undefined 返回 undefined', () => {
    expect(serializeMcpErrorData(undefined, { sanitizeText: (text) => text })).toBeUndefined();
  });
});
