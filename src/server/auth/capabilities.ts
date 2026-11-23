import type { AuthConfig } from './config';

/** 不支持能力说明 */
export interface UnsupportedCapability {
  /** 是否支持 */
  supported: false;
  /** 原因说明 */
  reason: string;
}

/** 企业认证能力摘要 */
export interface AuthCapabilities {
  /** OIDC 能力 */
  oidc: Record<string, unknown>;
  /** LDAP 能力 */
  ldap: Record<string, unknown>;
  /** SCIM 能力 */
  scim: UnsupportedCapability;
  /** 实时目录同步能力 */
  directorySync: UnsupportedCapability;
}

/** SCIM 不支持原因 */
const SCIM_REASON =
  '当前版本未内置 SCIM 2.0 服务端，不接收 IdP 推送的用户与分组变更';
/** 目录同步不支持原因 */
const DIRECTORY_SYNC_REASON =
  '当前版本未内置实时目录同步引擎，目录变更在下一次登录时按分组重新解析';

/**
 * 生成认证能力摘要
 * @param config 认证配置
 * @returns 能力摘要
 */
export const describeAuthCapabilities = (
  config: AuthConfig,
): AuthCapabilities => {
  const oidc = config.oidc;
  const ldap = config.ldap;
  return {
    oidc: {
      enabled: Boolean(oidc),
      clientAuthMethod: oidc?.clientAuthMethod ?? 'none',
      privateKeyJwt: Boolean(oidc?.privateKeyPem),
      mtls: Boolean(oidc?.clientCertPem && oidc?.clientKeyPem),
      customCa: Boolean(oidc?.caPem),
      tlsVerify: oidc?.tlsVerify ?? true,
      refreshToken: Boolean(oidc),
      logoutRevocation: oidc ? 'best-effort' : false,
    },
    ldap: {
      enabled: Boolean(ldap),
      startTls: Boolean(ldap?.startTls),
      customCa: Boolean(ldap?.caPem || ldap?.caFile),
      mtls: Boolean(ldap?.certPem && ldap?.keyPem),
      tlsVerify: ldap?.tlsVerify ?? true,
    },
    scim: { supported: false, reason: SCIM_REASON },
    directorySync: { supported: false, reason: DIRECTORY_SYNC_REASON },
  };
};
