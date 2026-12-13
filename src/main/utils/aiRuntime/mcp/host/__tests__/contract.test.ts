/**
 * @jest-environment node
 */
// info MCP host 契约测试：身份、unit key、帧解码与错误编解码

import {
  decodeHostError,
  encodeHostError,
  encodeJsonLine,
  JsonLineDecoder,
  mcpIdentity,
  mcpPublicIdentity,
  mcpUnitKey,
  type McpStdioSpec,
} from '../contract';
import { MCPTransportError } from '../errors';

// info 构造 stdio spec
function stdioSpec(overrides: Partial<McpStdioSpec> = {}): McpStdioSpec {
  return {
    transport: 'stdio',
    command: 'node',
    args: ['server.js'],
    cwd: 'C:\\work',
    env: { MODE: 'test' },
    spawnEnv: { PATH: 'C:\\bin', MODE: 'test' },
    timeoutMs: 1000,
    ...overrides,
  };
}

describe('mcp host contract', () => {
  // info 身份对键顺序不敏感
  it('身份稳定且与 env 顺序无关', () => {
    const a = stdioSpec({ env: { A: '1', B: '2' }, spawnEnv: { PATH: 'x', A: '1', B: '2' } });
    const b = stdioSpec({ env: { B: '2', A: '1' }, spawnEnv: { B: '2', PATH: 'x', A: '1' } });
    expect(mcpIdentity(a)).toBe(mcpIdentity(b));
    expect(mcpIdentity(a)).toMatch(/^sha256:/);
  });

  // info 凭据继承变量变化视为新身份
  it('凭据变量变化改变身份，普通环境变量不影响', () => {
    const base = stdioSpec();
    const otherPath = stdioSpec({ spawnEnv: { PATH: 'y', MODE: 'test' } });
    const otherToken = stdioSpec({ spawnEnv: { PATH: 'C:\\bin', MODE: 'test', API_TOKEN: 'secret' } });
    expect(mcpIdentity(base)).toBe(mcpIdentity(otherPath));
    expect(mcpIdentity(base)).not.toBe(mcpIdentity(otherToken));
  });

  // info 远程身份包含全部请求头；刷新 token 即新身份
  it('远程身份包含 URL 与请求头', () => {
    const spec = {
      transport: 'http' as const,
      url: 'https://example.test/mcp',
      headers: { Authorization: 'Bearer a' },
      timeoutMs: 1000,
    };
    const refreshed = { ...spec, headers: { Authorization: 'Bearer b' } };
    expect(mcpIdentity(spec)).not.toBe(mcpIdentity(refreshed));
    expect(mcpPublicIdentity(spec)).toBe(mcpPublicIdentity(refreshed));
  });

  // info modern 共享一个 unit；legacy 按 instance 隔离
  it('modern 忽略 instance，legacy 包含 instance', () => {
    const spec = stdioSpec();
    expect(mcpUnitKey(spec, 'modern', 'a')).toBe(mcpUnitKey(spec, 'modern', 'b'));
    expect(mcpUnitKey(spec, 'legacy', 'a')).not.toBe(mcpUnitKey(spec, 'legacy', 'b'));
  });

  // info 分片输入可以拼成完整行
  it('JsonLineDecoder 处理跨 chunk 行', () => {
    const decoder = new JsonLineDecoder();
    const encoder = new TextEncoder();
    expect(decoder.push(encoder.encode('{"a":'))).toEqual([]);
    expect(decoder.push(encoder.encode('1}\n{"b":2}\n'))).toEqual(['{"a":1}', '{"b":2}']);
  });

  // info host 错误码可往返
  it('host 错误编码与解码', () => {
    const error = new MCPTransportError({
      transport: 'stdio',
      stage: 'connect',
      failure: 'timeout',
      message: 'boom',
      retryable: false,
      code: 7,
    });
    const encoded = encodeHostError(error, { code: 7, stderr: 'tail' });
    expect(encoded.code).toBe(1001);
    const decoded = decodeHostError(encoded);
    expect(decoded).toMatchObject({
      transport: 'stdio',
      stage: 'connect',
      failure: 'timeout',
      retryable: false,
      code: 7,
    });
    expect(decoded?.exit?.stderr).toBe('tail');
  });

  // info 非 host 错误不误判
  it('普通 JSON-RPC 错误不还原为 host 错误', () => {
    expect(decodeHostError({ code: -32601, message: 'nope' })).toBeUndefined();
  });

  // info 编码带换行
  it('encodeJsonLine 追加换行', () => {
    expect(encodeJsonLine({ a: 1 })).toBe('{"a":1}\n');
  });

  // info 行/段分隔符不得切断 JSON-RPC 帧
  it('encodeJsonLine 转义 U+0085/U+2028/U+2029 并保持单行', () => {
    const text = 'N:"\u0085",L:"\u2028",P:"\u2029"';
    const line = encodeJsonLine({ jsonrpc: '2.0', method: 'x', params: { text } });
    expect(line.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/)).toEqual([line.slice(0, -1), '']);
    expect(JSON.parse(line).params.text).toBe(text);
  });
});
