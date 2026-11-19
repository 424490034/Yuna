import {
  constants,
  createPublicKey,
  verify as verifySignature,
  type JsonWebKey,
} from 'node:crypto';
import { OidcError } from './discovery';

/** ID Token 头 */
export interface IdTokenHeader {
  /** 算法 */
  alg: string;
  /** 密钥标识 */
  kid: string;
  /** 类型 */
  typ: string;
}

/** ID Token 声明 */
export interface IdTokenClaims {
  /** 签发方 */
  iss: string;
  /** 主体 */
  sub: string;
  /** 受众 */
  aud: string | string[];
  /** 过期时间（秒） */
  exp: number;
  /** 签发时间（秒） */
  iat: number;
  /** 生效时间（秒） */
  nbf?: number;
  /** 随机数 */
  nonce?: string;
  /** 授权方 */
  azp?: string;
  /** 其他声明 */
  [key: string]: unknown;
}

/** ID Token 校验入参 */
export interface VerifyIdTokenInput {
  /** 紧凑序列化令牌 */
  token: string;
  /** 按 kid 取公钥 */
  getKey: (kid: string, alg: string) => Promise<JsonWebKey>;
  /** 期望签发方 */
  issuer: string;
  /** 客户端 ID */
  clientId: string;
  /** 期望随机数，刷新流程可不传 */
  nonce?: string;
  /** 当前时间 */
  now?: number;
  /** 允许时钟偏移 */
  clockSkewMs?: number;
}

/** 校验结果 */
export interface VerifiedIdToken {
  /** 头 */
  header: IdTokenHeader;
  /** 声明 */
  claims: IdTokenClaims;
}

/** 允许的签名算法 */
const ALLOWED_ALGORITHMS = new Set(['RS256', 'ES256', 'PS256']);

/**
 * 解码 Base64URL
 * @param value 原始文本
 * @returns 字节
 */
const decodeBase64Url = (value: string): Buffer => {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padding = normalized.length % 4;
  const padded = padding === 0 ? normalized : normalized + '='.repeat(4 - padding);
  return Buffer.from(padded, 'base64');
};

/**
 * 解析 JSON 片段
 * @param value 原始文本
 * @returns 对象
 */
const decodeJson = (value: string): Record<string, unknown> => {
  try {
    const parsed: unknown = JSON.parse(decodeBase64Url(value).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('invalid');
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new OidcError('OIDC_ID_TOKEN_INVALID', 'ID Token 格式非法');
  }
};

/**
 * 校验签名
 * @param alg 算法
 * @param data 签名数据
 * @param signature 签名值
 * @param jwk 公钥
 * @returns 是否通过
 */
const verifyWithKey = (
  alg: string,
  data: Buffer,
  signature: Buffer,
  jwk: JsonWebKey,
): boolean => {
  let key;
  try {
    key = createPublicKey({ key: jwk, format: 'jwk' });
  } catch {
    return false;
  }
  if (alg === 'RS256') {
    return verifySignature('RSA-SHA256', data, key, signature);
  }
  if (alg === 'PS256') {
    return verifySignature(
      'sha256',
      data,
      {
        key,
        padding: constants.RSA_PKCS1_PSS_PADDING,
        saltLength: constants.RSA_PSS_SALTLEN_DIGEST,
      },
      signature,
    );
  }
  return verifySignature(
    'sha256',
    data,
    { key, dsaEncoding: 'ieee-p1363' },
    signature,
  );
};

/**
 * 校验 ID Token
 * @param input 入参
 * @returns 校验结果
 */
export const verifyIdToken = async (
  input: VerifyIdTokenInput,
): Promise<VerifiedIdToken> => {
  const parts = input.token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new OidcError('OIDC_ID_TOKEN_INVALID', 'ID Token 格式非法');
  }
  const rawHeader = decodeJson(parts[0]);
  const rawClaims = decodeJson(parts[1]);
  const alg = typeof rawHeader.alg === 'string' ? rawHeader.alg : '';
  if (!ALLOWED_ALGORITHMS.has(alg)) {
    throw new OidcError('OIDC_ID_TOKEN_ALG', 'ID Token 签名算法不受支持');
  }
  const kid = typeof rawHeader.kid === 'string' ? rawHeader.kid : '';
  const signature = decodeBase64Url(parts[2]);
  const signed = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
  const jwk = await input.getKey(kid, alg);
  if (!verifyWithKey(alg, signed, signature, jwk)) {
    throw new OidcError('OIDC_ID_TOKEN_SIGNATURE', 'ID Token 签名校验失败');
  }

  const claims = rawClaims as IdTokenClaims;
  if (typeof claims.iss !== 'string' || claims.iss !== input.issuer) {
    throw new OidcError('OIDC_ID_TOKEN_ISSUER', 'ID Token 签发方不匹配');
  }
  if (typeof claims.sub !== 'string' || !claims.sub) {
    throw new OidcError('OIDC_ID_TOKEN_SUBJECT', 'ID Token 缺少主体');
  }
  const audiences = Array.isArray(claims.aud)
    ? claims.aud
    : typeof claims.aud === 'string'
      ? [claims.aud]
      : [];
  if (!audiences.includes(input.clientId)) {
    throw new OidcError('OIDC_ID_TOKEN_AUDIENCE', 'ID Token 受众不匹配');
  }
  if (audiences.length > 1 && claims.azp !== input.clientId) {
    throw new OidcError('OIDC_ID_TOKEN_AZP', 'ID Token 授权方不匹配');
  }
  const nowSeconds = Math.floor((input.now ?? Date.now()) / 1000);
  const skew = Math.floor((input.clockSkewMs ?? 60000) / 1000);
  if (typeof claims.exp !== 'number' || claims.exp + skew <= nowSeconds) {
    throw new OidcError('OIDC_ID_TOKEN_EXPIRED', 'ID Token 已过期');
  }
  if (typeof claims.iat !== 'number' || claims.iat - skew > nowSeconds) {
    throw new OidcError('OIDC_ID_TOKEN_IAT', 'ID Token 签发时间非法');
  }
  if (
    typeof claims.nbf === 'number' &&
    claims.nbf - skew > nowSeconds
  ) {
    throw new OidcError('OIDC_ID_TOKEN_NBF', 'ID Token 尚未生效');
  }
  if (input.nonce !== undefined && claims.nonce !== input.nonce) {
    throw new OidcError('OIDC_ID_TOKEN_NONCE', 'ID Token 随机数不匹配');
  }
  return {
    header: {
      alg,
      kid,
      typ: typeof rawHeader.typ === 'string' ? rawHeader.typ : 'JWT',
    },
    claims,
  };
};
