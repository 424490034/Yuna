import type {
  OidcClientAuthMethod,
  OidcConfig,
  OidcSigningAlgorithm,
} from '../config';
import {
  assertCertificateKeyPair,
  assertCertificatePem,
  parsePrivateKeyPem,
  resolvePemSource,
} from '../tlsMaterial';
import {
  DEFAULT_TIMEOUT_MS,
  parseBool,
  parseEnum,
  parseList,
  parsePositiveInt,
  redactUrl,
} from './env';

/** 默认 OIDC 范围 */
const DEFAULT_OIDC_SCOPES = ['openid', 'profile', 'email'];
/** 支持的客户端认证方式 */
const AUTH_METHODS: readonly OidcClientAuthMethod[] = [
  'client_secret_post',
  'client_secret_basic',
  'private_key_jwt',
  'mtls',
  'none',
];
/** 支持签名算法 */
const SIGNING_ALGORITHMS: readonly OidcSigningAlgorithm[] = [
  'RS256',
  'ES256',
  'PS256',
];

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

/** OIDC TLS 与客户端认证材料 */
interface OidcMaterial {
  /** 自定义 CA */
  caPem: string;
  /** 客户端证书 */
  clientCertPem: string;
  /** 客户端私钥 */
  clientKeyPem: string;
  /** 客户端私钥口令 */
  clientKeyPassphrase: string;
  /** private_key_jwt 私钥 */
  privateKeyPem: string;
  /** private_key_jwt 私钥口令 */
  privateKeyPassphrase: string;
}

/**
 * 读取 OIDC TLS 与客户端认证材料
 * @param env 环境变量
 * @param cwd 工作目录
 * @returns 认证材料
 */
const loadMaterial = (env: NodeJS.ProcessEnv, cwd: string): OidcMaterial => {
  const caPem = readPem(env.YUNA_OIDC_CA, env.YUNA_OIDC_CA_FILE, cwd, 'YUNA_OIDC_CA');
  if (caPem) {
    assertCertificatePem(caPem, 'YUNA_OIDC_CA');
  }
  const clientCertPem = readPem(
    env.YUNA_OIDC_CLIENT_CERT,
    env.YUNA_OIDC_CLIENT_CERT_FILE,
    cwd,
    'YUNA_OIDC_CLIENT_CERT',
  );
  const clientKeyPem = readPem(
    env.YUNA_OIDC_CLIENT_KEY,
    env.YUNA_OIDC_CLIENT_KEY_FILE,
    cwd,
    'YUNA_OIDC_CLIENT_KEY',
  );
  if (Boolean(clientCertPem) !== Boolean(clientKeyPem)) {
    throw new Error('YUNA_OIDC_CLIENT_CERT 与 YUNA_OIDC_CLIENT_KEY 必须同时配置');
  }
  const clientKeyPassphrase = env.YUNA_OIDC_CLIENT_KEY_PASSPHRASE || '';
  if (clientCertPem && clientKeyPem) {
    assertCertificatePem(clientCertPem, 'YUNA_OIDC_CLIENT_CERT');
    assertCertificateKeyPair(
      clientCertPem,
      clientKeyPem,
      clientKeyPassphrase,
      'YUNA_OIDC_CLIENT_CERT',
    );
  }
  const privateKeyPem = readPem(
    env.YUNA_OIDC_PRIVATE_KEY,
    env.YUNA_OIDC_PRIVATE_KEY_FILE,
    cwd,
    'YUNA_OIDC_PRIVATE_KEY',
  );
  const privateKeyPassphrase = env.YUNA_OIDC_PRIVATE_KEY_PASSPHRASE || '';
  if (privateKeyPem) {
    parsePrivateKeyPem(
      privateKeyPem,
      privateKeyPassphrase,
      'YUNA_OIDC_PRIVATE_KEY',
    );
  }
  return {
    caPem,
    clientCertPem,
    clientKeyPem,
    clientKeyPassphrase,
    privateKeyPem,
    privateKeyPassphrase,
  };
};

/**
 * 解析客户端认证方式
 * @param env 环境变量
 * @param material 认证材料
 * @param clientSecret 客户端密钥
 * @returns 认证方式
 */
const resolveClientAuthMethod = (
  env: NodeJS.ProcessEnv,
  material: OidcMaterial,
  clientSecret: string,
): OidcClientAuthMethod => {
  const inferred: OidcClientAuthMethod = material.privateKeyPem
    ? 'private_key_jwt'
    : material.clientCertPem && material.clientKeyPem
      ? 'mtls'
      : clientSecret
        ? 'client_secret_post'
        : 'none';
  const method = parseEnum(
    env.YUNA_OIDC_CLIENT_AUTH_METHOD,
    AUTH_METHODS,
    inferred,
    'YUNA_OIDC_CLIENT_AUTH_METHOD',
  );
  if (method === 'private_key_jwt' && !material.privateKeyPem) {
    throw new Error('YUNA_OIDC_CLIENT_AUTH_METHOD=private_key_jwt 需要配置私钥');
  }
  if (method === 'mtls' && !(material.clientCertPem && material.clientKeyPem)) {
    throw new Error('YUNA_OIDC_CLIENT_AUTH_METHOD=mtls 需要配置客户端证书与私钥');
  }
  return method;
};

/**
 * 构建 OIDC 配置，缺少必要字段时返回 null
 * @param env 环境变量
 * @param cwd 工作目录
 * @returns OIDC 配置
 */
export const buildOidcConfig = (
  env: NodeJS.ProcessEnv,
  cwd: string,
): OidcConfig | null => {
  const issuer = (env.YUNA_OIDC_ISSUER || '').trim().replace(/\/+$/, '');
  const clientId = (env.YUNA_OIDC_CLIENT_ID || '').trim();
  const redirectUri = (env.YUNA_OIDC_REDIRECT_URI || '').trim();
  if (!issuer || !clientId || !redirectUri) {
    return null;
  }
  try {
    const parsed = new URL(issuer);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('bad protocol');
    }
    new URL(redirectUri);
  } catch {
    throw new Error(
      `YUNA_OIDC_ISSUER 或 YUNA_OIDC_REDIRECT_URI 非法：${redactUrl(issuer)}`,
    );
  }
  const material = loadMaterial(env, cwd);
  const clientSecret = (env.YUNA_OIDC_CLIENT_SECRET || '').trim();
  return {
    enabled: true,
    issuer,
    clientId,
    clientSecret,
    redirectUri,
    scopes:
      parseList(env.YUNA_OIDC_SCOPES).length > 0
        ? parseList(env.YUNA_OIDC_SCOPES)
        : DEFAULT_OIDC_SCOPES,
    postLogoutRedirectUri: (env.YUNA_OIDC_POST_LOGOUT_REDIRECT_URI || '').trim(),
    roleClaim: (env.YUNA_OIDC_ROLE_CLAIM || 'groups').trim() || 'groups',
    usernameClaim:
      (env.YUNA_OIDC_USERNAME_CLAIM || 'preferred_username').trim() ||
      'preferred_username',
    displayNameClaim:
      (env.YUNA_OIDC_DISPLAY_NAME_CLAIM || 'name').trim() || 'name',
    emailClaim: (env.YUNA_OIDC_EMAIL_CLAIM || 'email').trim() || 'email',
    timeoutMs: parsePositiveInt(
      env.YUNA_OIDC_TIMEOUT_MS,
      DEFAULT_TIMEOUT_MS,
      'YUNA_OIDC_TIMEOUT_MS',
    ),
    clockSkewMs: parsePositiveInt(
      env.YUNA_OIDC_CLOCK_SKEW_MS,
      60000,
      'YUNA_OIDC_CLOCK_SKEW_MS',
    ),
    clientAuthMethod: resolveClientAuthMethod(env, material, clientSecret),
    privateKeyPem: material.privateKeyPem,
    privateKeyId: (env.YUNA_OIDC_PRIVATE_KEY_ID || '').trim(),
    privateKeyAlg: parseEnum(
      env.YUNA_OIDC_PRIVATE_KEY_ALG,
      SIGNING_ALGORITHMS,
      'RS256',
      'YUNA_OIDC_PRIVATE_KEY_ALG',
    ),
    privateKeyAudience: (env.YUNA_OIDC_PRIVATE_KEY_AUDIENCE || '').trim(),
    privateKeyPassphrase: material.privateKeyPassphrase,
    refreshScopes: parseList(env.YUNA_OIDC_REFRESH_SCOPES),
    caPem: material.caPem,
    tlsVerify: parseBool(env.YUNA_OIDC_TLS_VERIFY, true, 'YUNA_OIDC_TLS_VERIFY'),
    clientCertPem: material.clientCertPem,
    clientKeyPem: material.clientKeyPem,
    clientKeyPassphrase: material.clientKeyPassphrase,
  };
};
