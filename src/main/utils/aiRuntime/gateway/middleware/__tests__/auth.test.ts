/**
 * @jest-environment node
 */
// info 网关认证中间件测试：authorizeApiRequest 三分支（合法 key / 不匹配 key / 缺凭据头）
// info 依赖 mock：ensureGatewayApiKey（apiKeyStore）、apiKeyManager.verify（ApiKeyManager，virtual mock）

// info mock apiKeyStore（避免加载 electron-store/logger 依赖链）
const mockEnsureGatewayApiKey = jest.fn(() => '');
jest.mock('../../apiKeyStore', () => ({
  ensureGatewayApiKey: mockEnsureGatewayApiKey,
}));

// info mock ApiKeyManager（与 auth.ts import 解析到同一真实模块：
// info 从本测试文件相对解析为 src/main/utils/nodeServer/server/gateway/ApiKeyManager）
// info P2-key 双套 key 体系：明文 key 校验失败时追加校验 ApiKeyManager 管理的哈希 key
const mockVerifyApiKey = jest.fn(
  (
    _token: string,
  ): { valid: boolean; keyId?: string; rateLimitPerMinute?: number } => ({
    valid: false,
  }),
);
jest.mock('../../../../nodeServer/server/gateway/ApiKeyManager', () => ({
  apiKeyManager: { verify: mockVerifyApiKey },
}));

import { authorizeApiRequest, authorizeApiRequestDetailed } from '../auth';

describe('authorizeApiRequest', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info 默认：网关 key 已配置，明文校验失败，ApiKeyManager 哈希校验失败
    mockEnsureGatewayApiKey.mockReturnValue('sk-yuna-gateway-key');
    mockVerifyApiKey.mockReturnValue({ valid: false });
  });

  // info 用例 1：合法 key（与 getApiKey 返回一致）通过
  it('x-api-key 与网关 key 一致时放行', () => {
    const result = authorizeApiRequest('sk-yuna-gateway-key', undefined);

    expect(result).toBeUndefined();
    expect(mockVerifyApiKey).not.toHaveBeenCalled();
  });

  // info 用例 1b：Bearer token 与网关 key 一致也放行
  it('Bearer token 与网关 key 一致时放行', () => {
    const result = authorizeApiRequest(undefined, 'sk-yuna-gateway-key');

    expect(result).toBeUndefined();
  });

  // info 用例 2：不匹配 key 拒绝（403）
  it('不匹配 key 且 ApiKeyManager 校验失败时返回 403', () => {
    const result = authorizeApiRequest('sk-yuna-wrong-key', undefined);

    expect(result).toEqual({ status: 403, error: 'Forbidden' });
    expect(mockVerifyApiKey).toHaveBeenCalledWith('sk-yuna-wrong-key');
  });

  // info 用例 2b：P2-key 双套体系 —— 明文不匹配但 ApiKeyManager 哈希 key 校验通过时放行
  it('明文 key 不匹配但 ApiKeyManager 哈希 key 校验通过时放行', () => {
    mockVerifyApiKey.mockReturnValue({ valid: true });

    const result = authorizeApiRequest('sk-managed-hash-key', undefined);

    expect(result).toBeUndefined();
    expect(mockVerifyApiKey).toHaveBeenCalledWith('sk-managed-hash-key');
  });

  // info 用例 3：缺 Authorization / x-api-key 头拒绝（401）
  it('缺少凭据头时返回 401', () => {
    const result = authorizeApiRequest(undefined, undefined);

    expect(result).toEqual({
      status: 401,
      error: 'Unauthorized: missing credentials',
    });
    expect(mockVerifyApiKey).not.toHaveBeenCalled();
  });

  // info 用例 4：网关 key 未配置时 fail-closed 拒绝（401）
  it('网关 key 未配置时返回 401（fail-closed）', () => {
    mockEnsureGatewayApiKey.mockReturnValue('');

    const result = authorizeApiRequest('anything', undefined);

    expect(result).toEqual({
      status: 401,
      error: 'Unauthorized: gateway API key not configured',
    });
  });

  // info 详细判定：静态网关 key 返回不限速身份
  it('静态网关 key 返回不限速身份', () => {
    const decision = authorizeApiRequestDetailed('sk-yuna-gateway-key', undefined);

    expect(decision).toEqual({
      allowed: true,
      identity: { keyId: 'gateway-static', rateLimitPerMinute: 600 },
    });
  });

  // info 详细判定：托管 key 返回 keyId 与每分钟限额，供限流中间件使用
  it('托管 key 返回限流身份', () => {
    mockVerifyApiKey.mockReturnValue({
      valid: true,
      keyId: 'key-abc',
      rateLimitPerMinute: 30,
    });

    const decision = authorizeApiRequestDetailed('sk-managed-hash-key', undefined);

    expect(decision).toEqual({
      allowed: true,
      identity: { keyId: 'key-abc', rateLimitPerMinute: 30 },
    });
  });
});
