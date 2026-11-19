import type { LdapConfig } from '../config';
import type { IdentityProvider } from '../principal';
import { applyFilterTemplate, parseLdapFilter } from './filter';
import { createLdapClient, LdapError, type LdapClient } from './client';

/** LDAP 登录身份 */
export interface LdapIdentity {
  /** 身份提供方 */
  provider: IdentityProvider;
  /** 外部主体 */
  subject: string;
  /** 登录名 */
  username: string;
  /** 展示名 */
  displayName: string;
  /** 邮箱 */
  email: string;
  /** 分组 */
  groups: string[];
}

/** LDAP 认证器 */
export interface LdapAuthenticator {
  /** 校验用户名密码 */
  authenticate(input: {
    username: string;
    password: string;
  }): Promise<LdapIdentity>;
}

/** 创建 LDAP 认证器选项 */
export interface CreateLdapAuthenticatorOptions {
  /** LDAP 配置 */
  config: LdapConfig;
  /** 客户端工厂，用于测试注入 */
  clientFactory?: () => LdapClient;
}

/**
 * 为 Promise 增加总超时
 * @param promise 原始 Promise
 * @param timeoutMs 超时
 * @param onTimeout 超时回调
 * @returns 结果
 */
const withTimeout = <T>(
  promise: Promise<T>,
  timeoutMs: number,
  onTimeout: () => void,
): Promise<T> => {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        onTimeout();
      } catch {
        // 超时清理失败时忽略
      }
      reject(new LdapError('LDAP_TIMEOUT', 'LDAP 请求超时'));
    }, timeoutMs);
    timer.unref?.();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
};

/**
 * 读取条目第一个属性值
 * @param entry 条目属性
 * @param name 属性名
 * @returns 属性值
 */
const firstValue = (
  entry: Record<string, string[]>,
  name: string,
): string => {
  const values = entry[name.toLowerCase()];
  return Array.isArray(values) && values.length > 0 ? values[0] : '';
};

/**
 * 创建 LDAP 认证器
 * @param options 选项
 * @returns 认证器
 */
export const createLdapAuthenticator = (
  options: CreateLdapAuthenticatorOptions,
): LdapAuthenticator => {
  const config = options.config;

  return {
    async authenticate(input: {
      username: string;
      password: string;
    }): Promise<LdapIdentity> {
      const username = (input.username || '').trim();
      const password = input.password || '';
      if (!username || !password || password.length > 8192) {
        throw new LdapError('LDAP_INVALID_CREDENTIALS', 'LDAP 凭据无效');
      }

      const client = options.clientFactory
        ? options.clientFactory()
        : createLdapClient({ config });

      /** 执行认证流程 */
      const run = async (): Promise<LdapIdentity> => {
        if (config.startTls) {
          await client.startTls();
        }
        await client.bind(config.bindDn, config.bindDn ? config.bindPassword : '');
        const filter = parseLdapFilter(
          applyFilterTemplate(config.userFilter, username),
        );
        const entries = await client.search({
          base: config.userBase,
          filter,
          attributes: [
            config.usernameAttribute,
            config.displayNameAttribute,
            config.emailAttribute,
            config.groupAttribute,
          ],
          sizeLimit: 2,
        });
        if (entries.length === 0 || !entries[0].dn) {
          throw new LdapError('LDAP_INVALID_CREDENTIALS', 'LDAP 凭据无效');
        }
        const entry = entries[0];
        await client.bind(entry.dn, password);
        const resolvedUsername =
          firstValue(entry.attributes, config.usernameAttribute) || username;
        return {
          provider: 'ldap',
          subject: resolvedUsername,
          username: resolvedUsername,
          displayName:
            firstValue(entry.attributes, config.displayNameAttribute) ||
            resolvedUsername,
          email: firstValue(entry.attributes, config.emailAttribute),
          groups: entry.attributes[config.groupAttribute.toLowerCase()] ?? [],
        };
      };

      try {
        return await withTimeout(run(), config.timeoutMs * 4, () =>
          client.close(),
        );
      } catch (error) {
        if (error instanceof LdapError) {
          throw error;
        }
        throw new LdapError('LDAP_UNAVAILABLE', 'LDAP 服务不可达');
      } finally {
        try {
          client.close();
        } catch {
          // 关闭失败时忽略
        }
      }
    },
  };
};
