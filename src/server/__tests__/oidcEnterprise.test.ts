/**
 * @jest-environment node
 */
import {
  createPublicKey,
  generateKeyPairSync,
  sign as signData,
  verify as verifySignature,
  type JsonWebKey,
} from 'node:crypto';
import type { OidcConfig } from '../auth/config';
import { createOidcProvider } from '../auth/oidc/provider';
import { exchangeAuthorizationCode } from '../auth/oidc/tokenExchange';
import { createTestPki } from './helpers/pki';

/** 当前时间（秒） */
const nowSeconds = (): number => Math.floor(Date.now() / 1000);

/** Base64URL 编码 */
const b64 = (value: Buffer | string): string =>
  Buffer.from(value).toString('base64url');

/** JSON 响应 */
const json = (value: unknown, status = 200): Response =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/** 基础 OIDC 配置 */
const baseConfig = (): OidcConfig => ({
  enabled: true,
  issuer: 'https://issuer.example',
  clientId: 'client-1',
  clientSecret: 'secret-1',
  redirectUri: 'https://app.example/callback',
  scopes: ['openid', 'profile'],
  postLogoutRedirectUri: 'https://app.example/',
  roleClaim: 'groups',
  usernameClaim: 'preferred_username',
  displayNameClaim: 'name',
  emailClaim: 'email',
  timeoutMs: 2000,
  clockSkewMs: 1000,
});

/** 测试签名密钥 */
const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const rsaJwk = rsa.publicKey.export({ format: 'jwk' }) as JsonWebKey;
rsaJwk.kid = 'rsa-key';
rsaJwk.alg = 'RS256';

/** 构建 ID Token */
const buildIdToken = (claims: Record<string, unknown>): string => {
  const header = b64(JSON.stringify({ alg: 'RS256', kid: 'rsa-key', typ: 'JWT' }));
  const body = b64(JSON.stringify(claims));
  const signature = signData(
    'RSA-SHA256',
    Buffer.from(`${header}.${body}`, 'utf8'),
    rsa.privateKey,
  );
  return `${header}.${body}.${b64(signature)}`;
};

/** 发现文档 */
const discovery = (): Record<string, string> => ({
  issuer: 'https://issuer.example',
  authorization_endpoint: 'https://issuer.example/authorize',
  token_endpoint: 'https://issuer.example/token',
  jwks_uri: 'https://issuer.example/jwks',
  userinfo_endpoint: 'https://issuer.example/userinfo',
  end_session_endpoint: 'https://issuer.example/logout',
  revocation_endpoint: 'https://issuer.example/revoke',
});

describe('OIDC 企业认证', () => {
  const pki = createTestPki();

  it('使用 private_key_jwt 客户端断言交换令牌', async () => {
    const config: OidcConfig = {
      ...baseConfig(),
      clientSecret: '',
      clientAuthMethod: 'private_key_jwt',
      privateKeyPem: pki.privateKeyPem,
      privateKeyId: 'assertion-key',
      privateKeyAlg: 'RS256',
    };
    let captured = '';
    const tokens = await exchangeAuthorizationCode(
      {
        config,
        now: Date.now,
        request: async (_url, init) => {
          captured = String(init.body ?? '');
          return json({ access_token: 'a1', id_token: 'i1' });
        },
      },
      {
        code: 'code-1',
        redirectUri: 'https://app.example/callback',
        codeVerifier: 'verifier-1',
        tokenEndpoint: 'https://issuer.example/token',
      },
    );
    expect(tokens.idToken).toBe('i1');
    const body = new URLSearchParams(captured);
    expect(body.get('client_secret')).toBeNull();
    expect(body.get('client_assertion_type')).toBe(
      'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    );
    const assertion = body.get('client_assertion') ?? '';
    const [header, payload, signature] = assertion.split('.');
    const parsedHeader = JSON.parse(
      Buffer.from(header, 'base64url').toString(),
    ) as { alg?: string; kid?: string };
    expect(parsedHeader.alg).toBe('RS256');
    expect(parsedHeader.kid).toBe('assertion-key');
    const claims = JSON.parse(
      Buffer.from(payload, 'base64url').toString(),
    ) as Record<string, unknown>;
    expect(claims.iss).toBe('client-1');
    expect(claims.sub).toBe('client-1');
    expect(claims.aud).toBe('https://issuer.example/token');
    expect(
      verifySignature(
        'RSA-SHA256',
        Buffer.from(`${header}.${payload}`, 'utf8'),
        createPublicKey(pki.privateKeyPem),
        Buffer.from(signature, 'base64url'),
      ),
    ).toBe(true);
  });

  it('使用刷新令牌更新身份并保留轮换令牌', async () => {
    let refreshCalled = 0;
    let rotate = true;
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/.well-known/openid-configuration')) {
        return json(discovery());
      }
      if (url === 'https://issuer.example/jwks') {
        return json({ keys: [rsaJwk] });
      }
      if (url === 'https://issuer.example/token') {
        refreshCalled += 1;
        const claims = {
          iss: 'https://issuer.example',
          sub: 'subject-1',
          aud: 'client-1',
          exp: nowSeconds() + 600,
          iat: nowSeconds(),
          preferred_username: 'alice',
          name: 'Alice',
          email: 'alice@example.com',
          groups: ['developers'],
        };
        return json({
          access_token: 'access-2',
          id_token: buildIdToken(claims),
          ...(rotate ? { refresh_token: 'refresh-2' } : {}),
          expires_in: 300,
        });
      }
      if (url === 'https://issuer.example/userinfo') {
        return json({ sub: 'subject-1', groups: ['developers'] });
      }
      return json({}, 404);
    }) as typeof fetch;
    const provider = createOidcProvider({ config: baseConfig(), fetchImpl });
    const refreshed = await provider.refresh({ refreshToken: 'refresh-1' });
    expect(refreshCalled).toBe(1);
    expect(refreshed.identity.subject).toBe('subject-1');
    expect(refreshed.identity.groups).toEqual(['developers']);
    expect(refreshed.refreshToken).toBe('refresh-2');
    expect(refreshed.accessTokenExpiresAt).toBeGreaterThan(Date.now());
    rotate = false;
    const kept = await provider.refresh({ refreshToken: 'refresh-2' });
    expect(kept.refreshToken).toBe('refresh-2');
  });

  it('刷新失败返回明确错误码', async () => {
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/.well-known/openid-configuration')) {
        return json(discovery());
      }
      return json({}, 400);
    }) as typeof fetch;
    const provider = createOidcProvider({ config: baseConfig(), fetchImpl });
    await expect(
      provider.refresh({ refreshToken: 'refresh-1' }),
    ).rejects.toMatchObject({ code: 'OIDC_TOKEN_HTTP_ERROR' });
  });

  it('登出时撤销刷新令牌并处理缺失端点', async () => {
    let revoked = '';
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/.well-known/openid-configuration')) {
        return json(discovery());
      }
      if (url === 'https://issuer.example/revoke') {
        revoked = String(init?.body ?? '');
        return json({});
      }
      return json({}, 404);
    }) as typeof fetch;
    const provider = createOidcProvider({ config: baseConfig(), fetchImpl });
    expect(await provider.revoke('refresh-1')).toBe(true);
    expect(new URLSearchParams(revoked).get('token')).toBe('refresh-1');
    const noRevoke = createOidcProvider({
      config: baseConfig(),
      fetchImpl: (async (input: string | URL | Request) => {
        if (String(input).endsWith('/.well-known/openid-configuration')) {
          const document = discovery();
          delete document.revocation_endpoint;
          return json(document);
        }
        return json({}, 404);
      }) as typeof fetch,
    });
    expect(await noRevoke.revoke('refresh-1')).toBe(false);
  });
});
