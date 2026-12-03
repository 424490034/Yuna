/**
 * @jest-environment node
 */
// info MCP OAuth 显式 scope 优先与会话所有权判定的纯核心测试

import {
  isSessionOwnedMcpOrigin,
  resolveInitialOAuthScope,
  shouldPersistOAuthToConfig,
} from '../mcpOAuthScopeCore';

describe('显式 OAuth scope 优先', () => {
  it('配置了 oauth.scope 时直接采用，忽略发现值', () => {
    expect(
      resolveInitialOAuthScope({
        explicitScope: 'read:files write:files',
        advertisedScopes: ['admin', 'offline_access'],
      }),
    ).toEqual({ scope: 'read:files write:files', source: 'explicit' });
  });

  it('无显式 scope 时合并去重广播 scope', () => {
    expect(
      resolveInitialOAuthScope({ advertisedScopes: ['read', 'write', 'read'] }),
    ).toEqual({ scope: 'read write', source: 'advertised' });
  });

  it('显式 scope 仅含空白时回退广播 scope', () => {
    expect(
      resolveInitialOAuthScope({ explicitScope: '   ', advertisedScopes: ['read'] }),
    ).toEqual({ scope: 'read', source: 'advertised' });
  });

  it('两者都没有时返回 none', () => {
    expect(resolveInitialOAuthScope({})).toEqual({ scope: '', source: 'none' });
  });
});

describe('会话所有权', () => {
  it('mount 与 ephemeral 属于会话所有权，不回写用户配置', () => {
    expect(isSessionOwnedMcpOrigin('mounted')).toBe(true);
    expect(isSessionOwnedMcpOrigin('ephemeral')).toBe(true);
    expect(shouldPersistOAuthToConfig('mounted')).toBe(false);
    expect(shouldPersistOAuthToConfig('ephemeral')).toBe(false);
  });

  it('配置来源可写回用户配置', () => {
    expect(isSessionOwnedMcpOrigin('config')).toBe(false);
    expect(shouldPersistOAuthToConfig('config')).toBe(true);
  });
});
