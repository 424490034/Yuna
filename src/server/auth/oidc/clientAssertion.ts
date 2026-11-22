import {
  constants,
  createPrivateKey,
  randomUUID,
  sign as signData,
} from 'node:crypto';
import type { OidcSigningAlgorithm } from '../config';

/** 客户端断言入参 */
export interface ClientAssertionInput {
  /** 客户端 ID */
  clientId: string;
  /** 私钥 PEM */
  privateKeyPem: string;
  /** 签名算法 */
  algorithm: OidcSigningAlgorithm;
  /** 密钥标识 */
  keyId: string;
  /** 私钥口令 */
  passphrase?: string;
  /** 断言受众 */
  audience: string;
  /** 当前时间（毫秒） */
  now?: number;
  /** 有效期（秒） */
  ttlSeconds?: number;
}

/** Base64URL 编码 */
const toBase64Url = (value: Buffer | string): string =>
  Buffer.from(value).toString('base64url');

/**
 * 签名数据
 * @param algorithm 签名算法
 * @param data 待签名数据
 * @param privateKeyPem 私钥 PEM
 * @returns 签名值
 */
const signWithAlgorithm = (
  algorithm: OidcSigningAlgorithm,
  data: Buffer,
  privateKeyPem: string,
  passphrase: string,
): Buffer => {
  const key = createPrivateKey({
    key: privateKeyPem,
    format: 'pem',
    ...(passphrase ? { passphrase } : {}),
  });
  if (algorithm === 'RS256') {
    return signData('RSA-SHA256', data, key);
  }
  if (algorithm === 'PS256') {
    return signData('sha256', data, {
      key,
      padding: constants.RSA_PKCS1_PSS_PADDING,
      saltLength: constants.RSA_PSS_SALTLEN_DIGEST,
    });
  }
  return signData('sha256', data, { key, dsaEncoding: 'ieee-p1363' });
};

/**
 * 创建 private_key_jwt 客户端断言
 * @param input 入参
 * @returns 紧凑序列化 JWT
 */
export const createClientAssertion = (input: ClientAssertionInput): string => {
  const nowSeconds = Math.floor((input.now ?? Date.now()) / 1000);
  const ttlSeconds = input.ttlSeconds ?? 60;
  const header: Record<string, string> = {
    alg: input.algorithm,
    typ: 'JWT',
  };
  if (input.keyId) {
    header.kid = input.keyId;
  }
  const claims = {
    iss: input.clientId,
    sub: input.clientId,
    aud: input.audience,
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
    jti: randomUUID(),
  };
  const encodedHeader = toBase64Url(JSON.stringify(header));
  const encodedClaims = toBase64Url(JSON.stringify(claims));
  const data = Buffer.from(`${encodedHeader}.${encodedClaims}`, 'utf8');
  const signature = signWithAlgorithm(
    input.algorithm,
    data,
    input.privateKeyPem,
    input.passphrase ?? '',
  );
  return `${encodedHeader}.${encodedClaims}.${toBase64Url(signature)}`;
};
