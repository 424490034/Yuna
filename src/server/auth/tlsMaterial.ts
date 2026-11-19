import { createPrivateKey, X509Certificate, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** PEM 来源检查入参 */
export interface PemSourceInput {
  /** 内联 PEM 内容 */
  inline: string;
  /** PEM 文件路径 */
  file: string;
  /** 工作目录 */
  cwd: string;
  /** 配置项名称，用于脱敏报错 */
  label: string;
}

/** TLS 证书链错误分类 */
export type TlsFailureKind =
  | 'certificate-chain'
  | 'hostname'
  | 'client-certificate'
  | 'unknown';

/** 证书 PEM 匹配规则 */
const CERTIFICATE_PATTERN =
  /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g;

/** TLS 错误码映射 */
const TLS_ERROR_CODES: Record<string, TlsFailureKind> = {
  DEPTH_ZERO_SELF_SIGNED_CERT: 'certificate-chain',
  SELF_SIGNED_CERT_IN_CHAIN: 'certificate-chain',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'certificate-chain',
  UNABLE_TO_GET_ISSUER_CERT: 'certificate-chain',
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: 'certificate-chain',
  UNABLE_TO_DECRYPT_CERT_SIGNATURE: 'certificate-chain',
  CERT_HAS_EXPIRED: 'certificate-chain',
  CERT_NOT_YET_VALID: 'certificate-chain',
  CERT_UNTRUSTED: 'certificate-chain',
  CERT_REVOKED: 'certificate-chain',
  ERR_TLS_CERT_ALTNAME_INVALID: 'hostname',
  HOSTNAME_MISMATCH: 'hostname',
  ERR_SSL_TLSV1_ALERT_UNKNOWN_CA: 'client-certificate',
  ERR_SSL_TLSV1_ALERT_BAD_CERTIFICATE: 'client-certificate',
  ERR_SSL_TLSV1_ALERT_CERTIFICATE_REQUIRED: 'client-certificate',
};

/**
 * 读取 PEM 内容
 * @param input 来源检查入参
 * @returns PEM 内容，未配置时为空字符串
 */
export const resolvePemSource = (input: PemSourceInput): string => {
  const inline = input.inline.trim();
  const file = input.file.trim();
  if (inline && file) {
    throw new Error(`${input.label} 检查失败：路径与内容不能同时配置`);
  }
  if (inline) {
    return inline;
  }
  if (!file) {
    return '';
  }
  try {
    return readFileSync(path.resolve(input.cwd, file), 'utf8').trim();
  } catch {
    throw new Error(`${input.label} 检查失败：文件不可读`);
  }
};

/**
 * 校验证书链 PEM
 * @param pem 证书内容
 * @param label 配置项名称
 */
export const assertCertificatePem = (pem: string, label: string): void => {
  const blocks = pem.match(CERTIFICATE_PATTERN) ?? [];
  if (blocks.length === 0) {
    throw new Error(`${label} 检查失败：未包含有效证书`);
  }
  for (const block of blocks) {
    try {
      new X509Certificate(block);
    } catch {
      throw new Error(`${label} 检查失败：证书解析失败`);
    }
  }
};

/**
 * 解析私钥 PEM
 * @param pem 私钥内容
 * @param passphrase 私钥口令
 * @param label 配置项名称
 * @returns 私钥对象
 */
export const parsePrivateKeyPem = (
  pem: string,
  passphrase: string,
  label: string,
): KeyObject => {
  try {
    return createPrivateKey({
      key: pem,
      format: 'pem',
      ...(passphrase ? { passphrase } : {}),
    });
  } catch {
    throw new Error(`${label} 检查失败：私钥解析失败`);
  }
};

/**
 * 校验客户端证书与私钥匹配
 * @param certPem 证书内容
 * @param keyPem 私钥内容
 * @param passphrase 私钥口令
 * @param label 配置项名称
 */
export const assertCertificateKeyPair = (
  certPem: string,
  keyPem: string,
  passphrase: string,
  label: string,
): void => {
  const block = certPem.match(CERTIFICATE_PATTERN)?.[0] ?? '';
  if (!block) {
    throw new Error(`${label} 检查失败：未包含有效证书`);
  }
  const key = parsePrivateKeyPem(keyPem, passphrase, label);
  try {
    const certificate = new X509Certificate(block);
    if (!certificate.checkPrivateKey(key)) {
      throw new Error('mismatch');
    }
  } catch {
    throw new Error(`${label} 检查失败：证书与私钥不匹配`);
  }
};

/**
 * 读取 TLS 错误码
 * @param error 原始错误
 * @returns 错误码
 */
const readErrorCode = (error: unknown): string => {
  if (typeof error !== 'object' || error === null) {
    return '';
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : '';
};

/**
 * 分类 TLS 握手错误
 * @param error 原始错误
 * @returns 错误分类
 */
export const classifyTlsFailure = (error: unknown): TlsFailureKind =>
  TLS_ERROR_CODES[readErrorCode(error)] ?? 'unknown';
