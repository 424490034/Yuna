/**
 * @jest-environment node
 */
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import type { OidcConfig } from '../auth/config';
import { toOidcTlsOptions } from '../auth/oidc/provider';
import { createOidcFetch } from '../auth/oidc/tlsFetch';
import { createTestPki } from './helpers/pki';

/** 启动 HTTPS 服务 */
const startServer = async (input: {
  key: string;
  cert: string;
  ca?: string;
  requireClientCert?: boolean;
}): Promise<{ server: https.Server; url: string }> => {
  const server = https.createServer(
    {
      key: input.key,
      cert: input.cert,
      ...(input.ca ? { ca: input.ca } : {}),
      requestCert: Boolean(input.requireClientCert),
      rejectUnauthorized: Boolean(input.requireClientCert),
    },
    (_req, res) => {
      res.statusCode = 200;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ ok: true }));
    },
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return { server, url: `https://127.0.0.1:${port}/probe` };
};

/** 关闭服务 */
const closeServer = (server: https.Server): Promise<void> =>
  new Promise<void>((resolve) => server.close(() => resolve()));

describe('OIDC 自定义 TLS', () => {
  const pki = createTestPki();

  it('使用私有 CA 校验证书链并拒绝未知 CA', async () => {
    const { server, url } = await startServer({
      key: pki.serverKeyPem,
      cert: pki.serverCertPem,
    });
    try {
      const trusted = createOidcFetch({
        caPem: pki.caPem,
        clientCertPem: '',
        clientKeyPem: '',
        clientKeyPassphrase: '',
        verify: true,
      });
      const response = await trusted(url);
      expect(response.ok).toBe(true);
      expect(await response.json()).toEqual({ ok: true });

      const untrusted = createOidcFetch({
        caPem: '',
        clientCertPem: '',
        clientKeyPem: '',
        clientKeyPassphrase: '',
        verify: true,
      });
      await expect(untrusted(url)).rejects.toMatchObject({
        code: 'OIDC_TLS_CERT_ERROR',
      });
    } finally {
      await closeServer(server);
    }
  });

  it('允许显式关闭证书校验', async () => {
    const { server, url } = await startServer({
      key: pki.serverKeyPem,
      cert: pki.serverCertPem,
    });
    try {
      const fetchImpl = createOidcFetch({
        caPem: '',
        clientCertPem: '',
        clientKeyPem: '',
        clientKeyPassphrase: '',
        verify: false,
      });
      const response = await fetchImpl(url);
      expect(response.ok).toBe(true);
    } finally {
      await closeServer(server);
    }
  });

  it('使用客户端证书完成 mTLS', async () => {
    const { server, url } = await startServer({
      key: pki.serverKeyPem,
      cert: pki.serverCertPem,
      ca: pki.caPem,
      requireClientCert: true,
    });
    try {
      const fetchImpl = createOidcFetch({
        caPem: pki.caPem,
        clientCertPem: pki.clientCertPem,
        clientKeyPem: pki.clientKeyPem,
        clientKeyPassphrase: '',
        verify: true,
      });
      const response = await fetchImpl(url);
      expect(response.ok).toBe(true);
    } finally {
      await closeServer(server);
    }
  });

  it('按配置识别是否需要自定义请求实现', () => {
    const base: OidcConfig = {
      enabled: true,
      issuer: 'https://issuer.example',
      clientId: 'client-1',
      clientSecret: '',
      redirectUri: 'https://app.example/callback',
      scopes: ['openid'],
      postLogoutRedirectUri: '',
      roleClaim: 'groups',
      usernameClaim: 'preferred_username',
      displayNameClaim: 'name',
      emailClaim: 'email',
      timeoutMs: 1000,
      clockSkewMs: 1000,
    };
    expect(toOidcTlsOptions(base)).toBeNull();
    expect(toOidcTlsOptions({ ...base, caPem: pki.caPem })?.caPem).toContain(
      'BEGIN CERTIFICATE',
    );
    expect(toOidcTlsOptions({ ...base, tlsVerify: false })?.verify).toBe(false);
  });
});
