/**
 * @jest-environment node
 */
import {
  constants,
  generateKeyPairSync,
  sign as signData,
  type JsonWebKey,
  type KeyObject,
} from 'node:crypto';
import type { OidcConfig } from '../auth/config';
import {
  createCodeChallenge,
  createOidcProvider,
  OidcError,
} from '../auth/oidc';
import { createJwksCache, parseJwks } from '../auth/oidc/jwks';
import { verifyIdToken } from '../auth/oidc/idToken';

/** Base64URL 编码 */
const b64 = (value: Buffer | string): string =>
  Buffer.from(value).toString('base64url');

/** 当前时间（秒） */
const nowSeconds = (): number => Math.floor(Date.now() / 1000);

/** 构建签名令牌 */
const buildToken = (
  payload: Record<string, unknown>,
  alg: 'RS256' | 'ES256' | 'PS256',
  kid: string,
  privateKey: KeyObject,
): string => {
  const header = b64(JSON.stringify({ alg, kid, typ: 'JWT' }));
  const body = b64(JSON.stringify(payload));
  const data = Buffer.from(`${header}.${body}`, 'utf8');
  let signature: Buffer;
  if (alg === 'RS256') {
    signature = signData('RSA-SHA256', data, privateKey);
  } else if (alg === 'PS256') {
    signature = signData(
      'sha256',
      data,
      {
        key: privateKey,
        padding: constants.RSA_PKCS1_PSS_PADDING,
        saltLength: constants.RSA_PSS_SALTLEN_DIGEST,
      },
    );
  } else {
    signature = signData('sha256', data, {
      key: privateKey,
      dsaEncoding: 'ieee-p1363',
    });
  }
  return `${header}.${body}.${b64(signature)}`;
};

/** RSA 测试密钥 */
const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const rsaJwk = rsa.publicKey.export({ format: 'jwk' }) as JsonWebKey;
rsaJwk.kid = 'rsa-key';
rsaJwk.alg = 'RS256';

/** EC 测试密钥 */
const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const ecJwk = ec.publicKey.export({ format: 'jwk' }) as JsonWebKey;
ecJwk.kid = 'ec-key';
ecJwk.alg = 'ES256';

/** PS256 测试密钥 */
const ps = generateKeyPairSync('rsa', { modulusLength: 2048 });
const psJwk = ps.publicKey.export({ format: 'jwk' }) as JsonWebKey;
psJwk.kid = 'ps-key';
psJwk.alg = 'PS256';

/** 基础声明 */
const baseClaims = (): Record<string, unknown> => ({
  iss: 'https://issuer.example',
  sub: 'subject-1',
  aud: 'client-1',
  exp: nowSeconds() + 600,
  iat: nowSeconds(),
  nonce: 'nonce-1',
  preferred_username: 'alice',
  name: 'Alice',
  email: 'alice@example.com',
  groups: ['developers'],
});

describe('OIDC ID Token 校验', () => {
  it('校验 RS256/ES256/PS256 签名与声明', async () => {
    const cases: Array<{
      alg: 'RS256' | 'ES256' | 'PS256';
      key: KeyObject;
      jwk: JsonWebKey;
    }> = [
      { alg: 'RS256', key: rsa.privateKey, jwk: rsaJwk },
      { alg: 'ES256', key: ec.privateKey, jwk: ecJwk },
      { alg: 'PS256', key: ps.privateKey, jwk: psJwk },
    ];
    for (const item of cases) {
      const kid =
        typeof item.jwk.kid === 'string' ? item.jwk.kid : '';
      const token = buildToken(baseClaims(), item.alg, kid, item.key);
      const verified = await verifyIdToken({
        token,
        getKey: async () => item.jwk,
        issuer: 'https://issuer.example',
        clientId: 'client-1',
        nonce: 'nonce-1',
      });
      expect(verified.claims.sub).toBe('subject-1');
      expect(verified.header.alg).toBe(item.alg);
    }
  });

  it('拒绝错误随机数、受众、签发方与过期令牌', async () => {
    const token = buildToken(baseClaims(), 'RS256', 'rsa-key', rsa.privateKey);
    const verify = (nonce: string) =>
      verifyIdToken({
        token,
        getKey: async () => rsaJwk,
        issuer: 'https://issuer.example',
        clientId: 'client-1',
        nonce,
      });
    await expect(verify('wrong')).rejects.toMatchObject({
      code: 'OIDC_ID_TOKEN_NONCE',
    });

    const wrongAudience = buildToken(
      { ...baseClaims(), aud: 'other' },
      'RS256',
      'rsa-key',
      rsa.privateKey,
    );
    await expect(
      verifyIdToken({
        token: wrongAudience,
        getKey: async () => rsaJwk,
        issuer: 'https://issuer.example',
        clientId: 'client-1',
        nonce: 'nonce-1',
      }),
    ).rejects.toMatchObject({ code: 'OIDC_ID_TOKEN_AUDIENCE' });

    const wrongIssuer = buildToken(
      { ...baseClaims(), iss: 'https://other.example' },
      'RS256',
      'rsa-key',
      rsa.privateKey,
    );
    await expect(
      verifyIdToken({
        token: wrongIssuer,
        getKey: async () => rsaJwk,
        issuer: 'https://issuer.example',
        clientId: 'client-1',
        nonce: 'nonce-1',
      }),
    ).rejects.toMatchObject({ code: 'OIDC_ID_TOKEN_ISSUER' });

    const expired = buildToken(
      { ...baseClaims(), exp: nowSeconds() - 600 },
      'RS256',
      'rsa-key',
      rsa.privateKey,
    );
    await expect(
      verifyIdToken({
        token: expired,
        getKey: async () => rsaJwk,
        issuer: 'https://issuer.example',
        clientId: 'client-1',
        nonce: 'nonce-1',
      }),
    ).rejects.toMatchObject({ code: 'OIDC_ID_TOKEN_EXPIRED' });
  });

  it('拒绝篡改签名与不支持的算法', async () => {
    const token = buildToken(baseClaims(), 'RS256', 'rsa-key', rsa.privateKey);
    const tampered = `${token.split('.').slice(0, 2).join('.')}.${b64('bad')}`;
    await expect(
      verifyIdToken({
        token: tampered,
        getKey: async () => rsaJwk,
        issuer: 'https://issuer.example',
        clientId: 'client-1',
        nonce: 'nonce-1',
      }),
    ).rejects.toMatchObject({ code: 'OIDC_ID_TOKEN_SIGNATURE' });

    const noneHeader = b64(JSON.stringify({ alg: 'none', kid: 'rsa-key' }));
    const noneToken = `${noneHeader}.${b64(JSON.stringify(baseClaims()))}.`;
    await expect(
      verifyIdToken({
        token: noneToken,
        getKey: async () => rsaJwk,
        issuer: 'https://issuer.example',
        clientId: 'client-1',
        nonce: 'nonce-1',
      }),
    ).rejects.toBeInstanceOf(OidcError);
  });
});

describe('OIDC JWKS 缓存', () => {
  it('按 kid 与算法取公钥并拒绝未知密钥', async () => {
    const cache = createJwksCache({
      jwksUri: 'https://issuer.example/jwks',
      fetchJson: async () => ({ keys: [rsaJwk] }),
    });
    const key = await cache.get('rsa-key', 'RS256');
    expect(key.kid).toBe('rsa-key');
    await expect(cache.get('missing', 'RS256')).rejects.toMatchObject({
      code: 'OIDC_JWKS_KEY_NOT_FOUND',
    });
  });

  it('解析非法 JWKS 时抛出错误', () => {
    expect(() => parseJwks({ keys: [] })).toThrow(OidcError);
    expect(() => parseJwks(null)).toThrow(OidcError);
  });
});

describe('OIDC 授权码流程', () => {
  it('生成 PKCE/state/nonce 并完成令牌交换与身份提取', async () => {
    const config: OidcConfig = {
      enabled: true,
      issuer: 'https://issuer.example',
      clientId: 'client-1',
      clientSecret: 'secret-1',
      redirectUri: 'https://app.example/api/auth/oidc/callback',
      scopes: ['openid', 'profile', 'email'],
      postLogoutRedirectUri: 'https://app.example/',
      roleClaim: 'groups',
      usernameClaim: 'preferred_username',
      displayNameClaim: 'name',
      emailClaim: 'email',
      timeoutMs: 2000,
      clockSkewMs: 1000,
    };
    let capturedNonce = '';
    const calls: Array<{ url: string; body: string }> = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const json = (value: unknown) =>
        ({
          ok: true,
          status: 200,
          json: async () => value,
        }) as Response;
      if (url.endsWith('/.well-known/openid-configuration')) {
        return json({
          issuer: 'https://issuer.example',
          authorization_endpoint: 'https://issuer.example/authorize',
          token_endpoint: 'https://issuer.example/token',
          jwks_uri: 'https://issuer.example/jwks',
          userinfo_endpoint: 'https://issuer.example/userinfo',
          end_session_endpoint: 'https://issuer.example/logout',
        });
      }
      if (url === 'https://issuer.example/jwks') {
        return json({ keys: [rsaJwk] });
      }
      if (url === 'https://issuer.example/token') {
        calls.push({ url, body: String(init?.body ?? '') });
        const idToken = buildToken(
          { ...baseClaims(), nonce: capturedNonce },
          'RS256',
          'rsa-key',
          rsa.privateKey,
        );
        return json({ access_token: 'access-1', id_token: idToken });
      }
      if (url === 'https://issuer.example/userinfo') {
        return json({ sub: 'subject-1', email: 'alice@example.com' });
      }
      throw new Error(`unexpected url ${url}`);
    }) as typeof fetch;

    const provider = createOidcProvider({ config, fetchImpl });
    const request = await provider.authorizationRequest({ returnTo: '/tasks' });
    const url = new URL(request.url);
    const state = url.searchParams.get('state') ?? '';
    const nonce = url.searchParams.get('nonce') ?? '';
    const challenge = url.searchParams.get('code_challenge') ?? '';
    capturedNonce = nonce;
    expect(state).toBe(request.state);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('scope')).toContain('openid');

    const result = await provider.handleCallback({ code: 'code-1', state });
    expect(result.identity.username).toBe('alice');
    expect(result.identity.email).toBe('alice@example.com');
    expect(result.identity.groups).toEqual(['developers']);
    expect(result.returnTo).toBe('/tasks');
    expect(calls).toHaveLength(1);
    const body = new URLSearchParams(calls[0].body);
    expect(body.get('code')).toBe('code-1');
    expect(body.get('client_secret')).toBe('secret-1');
    expect(createCodeChallenge(body.get('code_verifier') ?? '')).toBe(challenge);
  });

  it('拒绝重放或伪造 state', async () => {
    const provider = createOidcProvider({
      config: {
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
        timeoutMs: 2000,
        clockSkewMs: 1000,
      },
      fetchImpl: (async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          issuer: 'https://issuer.example',
          authorization_endpoint: 'https://issuer.example/authorize',
          token_endpoint: 'https://issuer.example/token',
          jwks_uri: 'https://issuer.example/jwks',
        }),
      })) as unknown as typeof fetch,
    });
    await expect(
      provider.handleCallback({ code: 'code', state: 'forged' }),
    ).rejects.toMatchObject({ code: 'OIDC_STATE_INVALID' });
  });
});
