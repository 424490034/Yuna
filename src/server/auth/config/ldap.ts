import path from 'node:path';
import type { LdapConfig } from '../config';
import {
  assertCertificateKeyPair,
  assertCertificatePem,
  resolvePemSource,
} from '../tlsMaterial';
import {
  DEFAULT_TIMEOUT_MS,
  parseBool,
  parsePositiveInt,
  redactUrl,
} from './env';

/** 默认 LDAP 过滤器模板 */
const DEFAULT_LDAP_USER_FILTER = '(uid={{username}})';

/**
 * 读取内联或文件 PEM
 * @param inlineEnv 内联变量值
 * @param fileEnv 文件变量值
 * @param cwd 工作目录
 * @param label 配置项名称
 * @returns PEM 内容
 */
const readPem = (
  inlineEnv: string | undefined,
  fileEnv: string | undefined,
  cwd: string,
  label: string,
): string =>
  resolvePemSource({
    inline: inlineEnv || '',
    file: fileEnv || '',
    cwd,
    label,
  });

/** LDAP TLS 材料 */
interface LdapMaterial {
  /** 自定义 CA */
  caPem: string;
  /** 客户端证书 */
  certPem: string;
  /** 客户端私钥 */
  keyPem: string;
  /** 客户端私钥口令 */
  keyPassphrase: string;
}

/**
 * 读取 LDAP TLS 材料
 * @param env 环境变量
 * @param cwd 工作目录
 * @param caFile 旧版 CA 文件路径
 * @returns TLS 材料
 */
const loadMaterial = (
  env: NodeJS.ProcessEnv,
  cwd: string,
  caFile: string,
): LdapMaterial => {
  const caPem = readPem(env.YUNA_LDAP_CA, caFile, cwd, 'YUNA_LDAP_CA');
  if (caPem) {
    assertCertificatePem(caPem, 'YUNA_LDAP_CA');
  }
  const certPem = readPem(
    env.YUNA_LDAP_CLIENT_CERT,
    env.YUNA_LDAP_CLIENT_CERT_FILE,
    cwd,
    'YUNA_LDAP_CLIENT_CERT',
  );
  const keyPem = readPem(
    env.YUNA_LDAP_CLIENT_KEY,
    env.YUNA_LDAP_CLIENT_KEY_FILE,
    cwd,
    'YUNA_LDAP_CLIENT_KEY',
  );
  if (Boolean(certPem) !== Boolean(keyPem)) {
    throw new Error('YUNA_LDAP_CLIENT_CERT 与 YUNA_LDAP_CLIENT_KEY 必须同时配置');
  }
  const keyPassphrase = env.YUNA_LDAP_CLIENT_KEY_PASSPHRASE || '';
  if (certPem && keyPem) {
    assertCertificatePem(certPem, 'YUNA_LDAP_CLIENT_CERT');
    assertCertificateKeyPair(
      certPem,
      keyPem,
      keyPassphrase,
      'YUNA_LDAP_CLIENT_CERT',
    );
  }
  return { caPem, certPem, keyPem, keyPassphrase };
};

/**
 * 构建 LDAP 配置，缺少必要字段时返回 null
 * @param env 环境变量
 * @param cwd 工作目录
 * @returns LDAP 配置
 */
export const buildLdapConfig = (
  env: NodeJS.ProcessEnv,
  cwd: string,
): LdapConfig | null => {
  const url = (env.YUNA_LDAP_URL || '').trim();
  const userBase = (env.YUNA_LDAP_USER_BASE || '').trim();
  if (!url || !userBase) {
    return null;
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'ldap:' && parsed.protocol !== 'ldaps:') {
      throw new Error('bad protocol');
    }
  } catch {
    throw new Error(`YUNA_LDAP_URL 非法：${redactUrl(url)}`);
  }
  const caFile = (env.YUNA_LDAP_CA_FILE || '').trim();
  const material = loadMaterial(env, cwd, caFile);
  return {
    enabled: true,
    url,
    startTls: parseBool(env.YUNA_LDAP_STARTTLS, false, 'YUNA_LDAP_STARTTLS'),
    tlsVerify: parseBool(env.YUNA_LDAP_TLS_VERIFY, true, 'YUNA_LDAP_TLS_VERIFY'),
    caFile: caFile ? path.resolve(cwd, caFile) : '',
    caPem: material.caPem,
    certPem: material.certPem,
    keyPem: material.keyPem,
    keyPassphrase: material.keyPassphrase,
    bindDn: (env.YUNA_LDAP_BIND_DN || '').trim(),
    bindPassword: env.YUNA_LDAP_BIND_PASSWORD || '',
    userBase,
    userFilter:
      (env.YUNA_LDAP_USER_FILTER || '').trim() || DEFAULT_LDAP_USER_FILTER,
    usernameAttribute:
      (env.YUNA_LDAP_USERNAME_ATTRIBUTE || 'uid').trim() || 'uid',
    displayNameAttribute:
      (env.YUNA_LDAP_DISPLAY_NAME_ATTRIBUTE || 'cn').trim() || 'cn',
    emailAttribute:
      (env.YUNA_LDAP_EMAIL_ATTRIBUTE || 'mail').trim() || 'mail',
    groupAttribute:
      (env.YUNA_LDAP_GROUP_ATTRIBUTE || 'memberOf').trim() || 'memberOf',
    timeoutMs: parsePositiveInt(
      env.YUNA_LDAP_TIMEOUT_MS,
      DEFAULT_TIMEOUT_MS,
      'YUNA_LDAP_TIMEOUT_MS',
    ),
  };
};
