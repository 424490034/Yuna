/**
 * @jest-environment node
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describeAuthCapabilities } from '../auth/capabilities';
import { toPublicAuthConfig } from '../auth/config';
import { loadServerConfig } from '../config';
import { createTestPki } from './helpers/pki';

/** OIDC 最小配置 */
const oidcEnv = (): Record<string, string> => ({
  YUNA_OIDC_ISSUER: 'https://issuer.example',
  YUNA_OIDC_CLIENT_ID: 'client-1',
  YUNA_OIDC_REDIRECT_URI: 'https://app.example/api/auth/oidc/callback',
});

describe('企业认证配置', () => {
  let tempDir = '';

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'yuna-auth-enterprise-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('加载私有 CA 文件与内联证书链', () => {
    const pki = createTestPki();
    writeFileSync(path.join(tempDir, 'ca.pem'), pki.caPem, 'utf8');
    const fromFile = loadServerConfig({
      env: { ...oidcEnv(), YUNA_OIDC_CA_FILE: 'ca.pem' },
      cwd: tempDir,
    });
    expect(fromFile.auth.oidc?.caPem).toContain('BEGIN CERTIFICATE');
    expect(fromFile.auth.oidc?.tlsVerify).toBe(true);
    const inline = loadServerConfig({
      env: { ...oidcEnv(), YUNA_OIDC_CA: pki.caPem },
      cwd: tempDir,
    });
    expect(inline.auth.oidc?.caPem).toContain('BEGIN CERTIFICATE');
  });

  it('拒绝缺失或不兼容的证书配置且不泄露路径', () => {
    const pki = createTestPki();
    expect(() =>
      loadServerConfig({
        env: { ...oidcEnv(), YUNA_OIDC_CA_FILE: 'missing-ca.pem' },
        cwd: tempDir,
      }),
    ).toThrow('YUNA_OIDC_CA 检查失败');
    try {
      loadServerConfig({
        env: { ...oidcEnv(), YUNA_OIDC_CA_FILE: 'missing-ca.pem' },
        cwd: tempDir,
      });
    } catch (error) {
      expect(String(error)).not.toContain('missing-ca.pem');
    }
    expect(() =>
      loadServerConfig({
        env: { ...oidcEnv(), YUNA_OIDC_CLIENT_CERT: pki.clientCertPem },
        cwd: tempDir,
      }),
    ).toThrow('必须同时配置');
    expect(() =>
      loadServerConfig({
        env: {
          ...oidcEnv(),
          YUNA_OIDC_CLIENT_CERT: pki.clientCertPem,
          YUNA_OIDC_CLIENT_KEY: pki.mismatchKeyPem,
        },
        cwd: tempDir,
      }),
    ).toThrow('证书与私钥不匹配');
    expect(() =>
      loadServerConfig({
        env: {
          ...oidcEnv(),
          YUNA_OIDC_CLIENT_AUTH_METHOD: 'private_key_jwt',
        },
        cwd: tempDir,
      }),
    ).toThrow('private_key_jwt 需要配置私钥');
  });

  it('识别 mTLS 与 private_key_jwt 配置', () => {
    const pki = createTestPki();
    const mtls = loadServerConfig({
      env: {
        ...oidcEnv(),
        YUNA_OIDC_CLIENT_CERT: pki.clientCertPem,
        YUNA_OIDC_CLIENT_KEY: pki.clientKeyPem,
      },
      cwd: tempDir,
    });
    expect(mtls.auth.oidc?.clientAuthMethod).toBe('mtls');
    expect(mtls.auth.oidc?.clientCertPem).toContain('BEGIN CERTIFICATE');
    const jwt = loadServerConfig({
      env: {
        ...oidcEnv(),
        YUNA_OIDC_CLIENT_AUTH_METHOD: 'private_key_jwt',
        YUNA_OIDC_PRIVATE_KEY: pki.privateKeyPem,
        YUNA_OIDC_PRIVATE_KEY_ID: 'key-1',
      },
      cwd: tempDir,
    });
    expect(jwt.auth.oidc?.clientAuthMethod).toBe('private_key_jwt');
    expect(jwt.auth.oidc?.privateKeyId).toBe('key-1');
    expect(jwt.auth.oidc?.privateKeyAlg).toBe('RS256');
    const encrypted = loadServerConfig({
      env: {
        ...oidcEnv(),
        YUNA_OIDC_CLIENT_AUTH_METHOD: 'private_key_jwt',
        YUNA_OIDC_PRIVATE_KEY: pki.encryptedPrivateKeyPem,
        YUNA_OIDC_PRIVATE_KEY_PASSPHRASE: 'test-passphrase',
      },
      cwd: tempDir,
    });
    expect(encrypted.auth.oidc?.privateKeyPassphrase).toBe('test-passphrase');
    expect(() =>
      loadServerConfig({
        env: {
          ...oidcEnv(),
          YUNA_OIDC_CLIENT_AUTH_METHOD: 'private_key_jwt',
          YUNA_OIDC_PRIVATE_KEY: pki.encryptedPrivateKeyPem,
        },
        cwd: tempDir,
      }),
    ).toThrow('私钥解析失败');
  });

  it('公开摘要与能力报告不包含凭据', () => {
    const pki = createTestPki();
    const config = loadServerConfig({
      env: {
        ...oidcEnv(),
        YUNA_OIDC_CLIENT_SECRET: 'oidc-secret-value',
        YUNA_OIDC_PRIVATE_KEY: pki.privateKeyPem,
        YUNA_LDAP_URL: 'ldaps://ldap.example:636',
        YUNA_LDAP_USER_BASE: 'ou=users,dc=example',
        YUNA_LDAP_BIND_PASSWORD: 'bind-secret-value',
        YUNA_LDAP_CA: pki.caPem,
      },
      cwd: tempDir,
    });
    const summary = JSON.stringify(toPublicAuthConfig(config.auth));
    expect(summary).not.toContain('oidc-secret-value');
    expect(summary).not.toContain('bind-secret-value');
    expect(summary).not.toContain('BEGIN');
    const capabilities = JSON.stringify(describeAuthCapabilities(config.auth));
    expect(capabilities).not.toContain('oidc-secret-value');
    expect(capabilities).not.toContain('BEGIN');
    expect(capabilities).toContain('"supported":false');
  });

  it('明确标记 SCIM 与实时目录同步不支持', () => {
    const config = loadServerConfig({
      env: {
        ...oidcEnv(),
        YUNA_LDAP_URL: 'ldaps://ldap.example:636',
        YUNA_LDAP_USER_BASE: 'ou=users,dc=example',
      },
      cwd: tempDir,
    });
    const capabilities = describeAuthCapabilities(config.auth);
    expect(capabilities.scim.supported).toBe(false);
    expect(capabilities.scim.reason).toContain('SCIM');
    expect(capabilities.directorySync.supported).toBe(false);
    expect(capabilities.oidc.mtls).toBe(false);
    expect(capabilities.ldap.enabled).toBe(true);
  });

  it('错误信息脱敏地址中的凭据', () => {
    try {
      loadServerConfig({
        env: {
          YUNA_LDAP_URL: 'ldaps://user:pass@bad host',
          YUNA_LDAP_USER_BASE: 'ou=users,dc=example',
        },
        cwd: tempDir,
      });
      throw new Error('expected failure');
    } catch (error) {
      expect(String(error)).not.toContain('pass');
    }
  });
});
