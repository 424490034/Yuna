// info MCP 403 insufficient_scope step-up challenge 提取与 scope 并集测试
import {
  extractStepUpChallengeFromError,
  extractStepUpChallengeFromResult,
  fetchAdvertisedScopes,
  mergeStepUpScopes,
} from '../stepUpChallengeCore';

describe('extractStepUpChallengeFromResult', () => {
  it('从 _meta 提取 insufficient_scope challenge', () => {
    const challenge = extractStepUpChallengeFromResult({
      isError: true,
      _meta: {
        'mcp/www_authenticate': [
          'Bearer error="insufficient_scope", scope="files:write repo:read", resource_metadata="https://api.example.com/.well-known/oauth-protected-resource"',
        ],
      },
    });
    expect(challenge?.scope).toBe('files:write repo:read');
    expect(challenge?.resourceMetadataUrl).toContain('/.well-known/oauth-protected-resource');
  });

  it('非 insufficient_scope 不触发', () => {
    expect(
      extractStepUpChallengeFromResult({
        isError: true,
        _meta: { 'mcp/www_authenticate': ['Bearer error="invalid_token"'] },
      }),
    ).toBeUndefined();
  });

  it('非错误结果不触发', () => {
    expect(
      extractStepUpChallengeFromResult({
        isError: false,
        _meta: { 'mcp/www_authenticate': ['Bearer error="insufficient_scope"'] },
      }),
    ).toBeUndefined();
  });
});

describe('extractStepUpChallengeFromError', () => {
  it('从 transport 错误消息尾提取 challenge', () => {
    const challenge = extractStepUpChallengeFromError(
      new Error(
        'Error POSTing to endpoint (HTTP 403): [WWW-Authenticate: Bearer error="insufficient_scope", scope="files:write"]',
      ),
    );
    expect(challenge?.headers).toHaveLength(1);
    expect(challenge?.scope).toBe('files:write');
  });

  it('无头但消息含 insufficient_scope 同样触发', () => {
    const challenge = extractStepUpChallengeFromError(
      new Error('MCP transport failed: insufficient_scope'),
    );
    expect(challenge).toBeDefined();
  });

  it('其他 403 不触发', () => {
    expect(
      extractStepUpChallengeFromError(new Error('HTTP 403 Forbidden')),
    ).toBeUndefined();
  });
});

describe('mergeStepUpScopes', () => {
  it('granted ∪ advertised ∪ challenged 去重保序', () => {
    expect(
      mergeStepUpScopes({
        granted: 'repo:read user:profile',
        advertised: ['files:write', 'repo:read'],
        challenged: 'files:write admin',
      }),
    ).toBe('repo:read user:profile files:write admin');
  });

  it('全空返回空串', () => {
    expect(mergeStepUpScopes({})).toBe('');
  });
});

describe('fetchAdvertisedScopes', () => {
  it('读取同源元数据 scopes_supported', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        resource: 'https://api.example.com/mcp',
        scopes_supported: ['repo:read', 'files:write'],
      }),
    });
    const scopes = await fetchAdvertisedScopes({
      serverUrl: 'https://api.example.com/mcp',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(scopes).toEqual(['repo:read', 'files:write']);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/.well-known/oauth-protected-resource');
  });

  it('元数据请求失败返回空数组', async () => {
    const fetchMock = jest.fn().mockRejectedValue(new Error('network'));
    const scopes = await fetchAdvertisedScopes({
      serverUrl: 'https://api.example.com/mcp',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(scopes).toEqual([]);
  });
});
