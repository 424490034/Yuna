/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import { loadServerConfig, toPublicConfig } from '../config';

/** 测试工作目录 */
const cwd = path.join(os.tmpdir(), 'yuna-auth-config');

describe('认证配置', () => {
  it('默认关闭 OIDC 与 LDAP，Cookie 采用安全默认值', () => {
    const config = loadServerConfig({ env: {}, cwd });
    expect(config.auth.oidc).toBeNull();
    expect(config.auth.ldap).toBeNull();
    expect(config.auth.cookie).toEqual({
      name: 'yuna_session',
      secure: false,
      sameSite: 'lax',
      ttlMs: 12 * 60 * 60 * 1000,
    });
    expect(config.auth.sessionFile).toBe(
      path.join(config.dataDir, 'auth-sessions.json'),
    );
    expect(config.auth.auditFile).toBe(
      path.join(config.dataDir, 'audit.jsonl'),
    );
  });

  it('解析 OIDC、LDAP、角色分组与 Cookie 策略', () => {
    const config = loadServerConfig({
      env: {
        YUNA_OIDC_ISSUER: 'https://issuer.example/',
        YUNA_OIDC_CLIENT_ID: 'client-1',
        YUNA_OIDC_CLIENT_SECRET: 'client-secret',
        YUNA_OIDC_REDIRECT_URI: 'https://app.example/api/auth/oidc/callback',
        YUNA_OIDC_SCOPES: 'openid, profile',
        YUNA_LDAP_URL: 'ldaps://ldap.example:636',
        YUNA_LDAP_USER_BASE: 'ou=users,dc=example',
        YUNA_LDAP_BIND_DN: 'cn=service,dc=example',
        YUNA_LDAP_BIND_PASSWORD: 'bind-secret',
        YUNA_LDAP_STARTTLS: 'false',
        YUNA_AUTH_OPERATOR_GROUPS: 'ops, root',
        YUNA_AUTH_DOWNLOADER_GROUPS: 'developers',
        YUNA_SESSION_COOKIE_SAMESITE: 'strict',
        YUNA_SESSION_TTL_MS: '60000',
        YUNA_TLS_CERT_FILE: 'certs/server.crt',
        YUNA_TLS_KEY_FILE: 'certs/server.key',
      },
      cwd,
    });
    expect(config.auth.oidc?.issuer).toBe('https://issuer.example');
    expect(config.auth.oidc?.clientId).toBe('client-1');
    expect(config.auth.oidc?.scopes).toEqual(['openid', 'profile']);
    expect(config.auth.ldap?.url).toBe('ldaps://ldap.example:636');
    expect(config.auth.roleGroups.operator).toEqual(['ops', 'root']);
    expect(config.auth.roleGroups.downloader).toEqual(['developers']);
    expect(config.auth.cookie.secure).toBe(true);
    expect(config.auth.cookie.sameSite).toBe('strict');
    expect(config.auth.cookie.ttlMs).toBe(60000);

    const publicConfig = JSON.stringify(toPublicConfig(config));
    expect(publicConfig).not.toContain('client-secret');
    expect(publicConfig).not.toContain('bind-secret');
    expect(publicConfig).toContain('"oidcEnabled":true');
    expect(publicConfig).toContain('"ldapEnabled":true');
  });

  it('拒绝非法 SameSite', () => {
    expect(() =>
      loadServerConfig({
        env: { YUNA_SESSION_COOKIE_SAMESITE: 'unknown' },
        cwd,
      }),
    ).toThrow('YUNA_SESSION_COOKIE_SAMESITE');
  });
});
