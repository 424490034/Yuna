/**
 * @jest-environment node
 */
// info host era 判定测试：discover 版本过滤（B 组）与拒绝版本回退握手（A 组判定）
import { MCPTransportError } from '../errors';
import { discoverResultOf, eraOfDiscoverError } from '../peers';
import { MCP_PROTOCOL_VERSION } from '../protocol';

// info 构造带 JSON-RPC 错误的传输错误
function rpcError(code: number, data?: unknown): MCPTransportError {
  return new MCPTransportError({
    transport: 'stdio',
    stage: 'protocol',
    failure: 'json_rpc',
    message: `rpc ${code}`,
    retryable: false,
    rpc: { code, message: `rpc ${code}`, data },
  });
}

describe('discoverResultOf：仅接受声明本版本的 discover', () => {
  it('supportedVersions 含 2026-07-28 → modern 结果', () => {
    const result = discoverResultOf({
      supportedVersions: [MCP_PROTOCOL_VERSION, '2025-11-25'],
      capabilities: { tools: {} },
    });
    expect(result?.supportedVersions).toContain(MCP_PROTOCOL_VERSION);
  });

  it('supportedVersions 不含 2026-07-28 → 视为非 modern（回退握手）', () => {
    expect(
      discoverResultOf({ supportedVersions: ['2025-11-25'], capabilities: {} }),
    ).toBeUndefined();
  });

  it('结构非法 → undefined', () => {
    expect(discoverResultOf({ supportedVersions: [], capabilities: {} })).toBeUndefined();
    expect(discoverResultOf({ supportedVersions: [MCP_PROTOCOL_VERSION] })).toBeUndefined();
    expect(discoverResultOf(null)).toBeUndefined();
  });
});

describe('eraOfDiscoverError：按错误码与 supported 判定 era', () => {
  it('-32022 且 supported 含握手版本 → legacy', () => {
    expect(
      eraOfDiscoverError(rpcError(-32022, { supported: ['2025-11-25'], requested: MCP_PROTOCOL_VERSION })),
    ).toBe('legacy');
  });

  it('-32022 但 supported 不含握手版本 → modern', () => {
    expect(eraOfDiscoverError(rpcError(-32022, { supported: ['2099-01-01'] }))).toBe('modern');
  });

  it('-32020 / -32021 为现代专属错误 → modern', () => {
    expect(eraOfDiscoverError(rpcError(-32020))).toBe('modern');
    expect(eraOfDiscoverError(rpcError(-32021))).toBe('modern');
  });

  it('方法不存在等普通错误 → 无 era 证据', () => {
    expect(eraOfDiscoverError(rpcError(-32601))).toBeUndefined();
    expect(eraOfDiscoverError(new Error('boom'))).toBeUndefined();
  });
});
