/**
 * @jest-environment node
 */
// info MCP OAuth RFC 9728 / RFC 6750 保护资源元数据核心单测
import {
  buildProtectedResourceMetadataUrl,
  isProtectedResourceAllowed,
  parseAuthChallengeList,
  parseProtectedResourceMetadata,
  parseWwwAuthenticateChallenge,
  resolveProtectedResourceMetadataUrl,
  selectAuthResource,
  selectAuthScope,
} from '../mcpOAuthResourceMetadataCore';

describe('parseWwwAuthenticateChallenge', () => {
  it('提取 resource_metadata / scope / error（引号与裸值均可）', () => {
    expect(
      parseWwwAuthenticateChallenge(
        'Bearer realm="mcp", resource_metadata="https://api.example.com/.well-known/oauth-protected-resource", scope="read write", error="insufficient_scope"',
      ),
    ).toEqual({
      resourceMetadataUrl: 'https://api.example.com/.well-known/oauth-protected-resource',
      scope: 'read write',
      error: 'insufficient_scope',
    });
    expect(
      parseWwwAuthenticateChallenge('Bearer resource_metadata=https://api.example.com/meta'),
    ).toEqual({ resourceMetadataUrl: 'https://api.example.com/meta' });
  });

  it('空值与非 Bearer 文本不产生字段', () => {
    expect(parseWwwAuthenticateChallenge('')).toEqual({});
    expect(parseWwwAuthenticateChallenge('Basic realm="x"')).toEqual({});
    expect(parseWwwAuthenticateChallenge('Bearer scope=""')).toEqual({});
  });

  it('多值合并取首个非空字段', () => {
    expect(
      parseAuthChallengeList([
        'Bearer error="invalid_token"',
        'Bearer resource_metadata="https://api.example.com/meta", scope="read"',
      ]),
    ).toEqual({
      error: 'invalid_token',
      resourceMetadataUrl: 'https://api.example.com/meta',
      scope: 'read',
    });
  });
});

describe('保护资源元数据地址', () => {
  it('按 RFC 9728 在 origin 与路径之间插入 well-known', () => {
    expect(buildProtectedResourceMetadataUrl('https://api.example.com/mcp')).toBe(
      'https://api.example.com/.well-known/oauth-protected-resource/mcp',
    );
    expect(buildProtectedResourceMetadataUrl('https://api.example.com/mcp/')).toBe(
      'https://api.example.com/.well-known/oauth-protected-resource/mcp',
    );
    expect(buildProtectedResourceMetadataUrl('https://api.example.com')).toBe(
      'https://api.example.com/.well-known/oauth-protected-resource',
    );
  });

  it('非 http(s) 地址不推导', () => {
    expect(buildProtectedResourceMetadataUrl('file:///tmp/x')).toBeUndefined();
    expect(buildProtectedResourceMetadataUrl(undefined)).toBeUndefined();
  });

  it('challenge 地址同源才采纳，跨源回退推导地址', () => {
    expect(
      resolveProtectedResourceMetadataUrl({
        serverUrl: 'https://api.example.com/mcp',
        challengeUrl: 'https://api.example.com/custom-meta',
      }),
    ).toBe('https://api.example.com/custom-meta');
    expect(
      resolveProtectedResourceMetadataUrl({
        serverUrl: 'https://api.example.com/mcp',
        challengeUrl: 'https://evil.example.net/meta',
      }),
    ).toBe('https://api.example.com/.well-known/oauth-protected-resource/mcp');
  });
});

describe('parseProtectedResourceMetadata', () => {
  it('解析 resource / scopes_supported / authorization_servers', () => {
    expect(
      parseProtectedResourceMetadata({
        resource: 'https://api.example.com/mcp',
        scopes_supported: ['read', 'write', 1, ''],
        authorization_servers: ['https://auth.example.com'],
      }),
    ).toEqual({
      resource: 'https://api.example.com/mcp',
      scopesSupported: ['read', 'write'],
      authorizationServers: ['https://auth.example.com'],
    });
  });

  it('非法文档回落空字段', () => {
    expect(parseProtectedResourceMetadata(null)).toEqual({
      scopesSupported: [],
      authorizationServers: [],
    });
  });
});

describe('资源地址校验与 scope 选择', () => {
  it('同源且路径前缀匹配才允许', () => {
    expect(
      isProtectedResourceAllowed(
        'https://api.example.com/mcp/tools',
        'https://api.example.com/mcp',
      ),
    ).toBe(true);
    expect(
      isProtectedResourceAllowed('https://api.example.com/mcp2', 'https://api.example.com/mcp'),
    ).toBe(false);
    expect(
      isProtectedResourceAllowed('https://other.example.com/mcp', 'https://api.example.com/mcp'),
    ).toBe(false);
  });

  it('元数据声明资源兼容时优先采用', () => {
    expect(
      selectAuthResource({
        serverUrl: 'https://api.example.com/mcp',
        metadata: {
          resource: 'https://api.example.com/mcp',
          scopesSupported: [],
          authorizationServers: [],
        },
      }),
    ).toEqual({ resource: 'https://api.example.com/mcp', source: 'metadata' });
    expect(
      selectAuthResource({
        serverUrl: 'https://api.example.com/mcp',
        metadata: {
          resource: 'https://evil.example.net/mcp',
          scopesSupported: [],
          authorizationServers: [],
        },
      }),
    ).toEqual({ resource: 'https://api.example.com/mcp', source: 'server' });
  });

  it('scope 优先级 challenge > 元数据 > 客户端', () => {
    expect(
      selectAuthScope({
        challengeScope: 'challenge',
        metadataScopes: ['meta'],
        clientScope: 'client',
      }),
    ).toBe('challenge');
    expect(selectAuthScope({ metadataScopes: ['a', 'b'], clientScope: 'client' })).toBe('a b');
    expect(selectAuthScope({ clientScope: 'client' })).toBe('client');
    expect(selectAuthScope({})).toBeUndefined();
  });
});
