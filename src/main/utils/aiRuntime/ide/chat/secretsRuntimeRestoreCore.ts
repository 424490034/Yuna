/**
 * 显示链凭据还原器：按当前设置与环境构建与发送链同口径的占位还原函数。
 *
 * 口径：
 * - 复用发送链相同的密钥来源（当前 provider/全部 provider/环境变量）与占位密钥文件；
 * - 只读构建，不改写会话快照；关闭态或构建失败返回 null，调用方按原样展示。
 */
import path from 'node:path';
import { app } from 'electron';
import { StoreStorageKey } from '../../../../consts';
import { createSecretObfuscator, resolveSecretTransformSetting } from '../../core/secrets/obfuscatorCore';
import { loadOrCreatePlaceholderKey } from '../../core/secrets/placeholderKeyCore';
import {
  collectEnvironmentSecretEntries,
  collectSecretEntries,
  mergeSecretEntries,
  type SecretEntry,
} from './secretsRedactCore';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';

/** 显示链还原函数 */
export type SecretRestoreFn = (text: string) => string;

/** 设置快照最小形状 */
interface SecretRestoreSnapshot {
  /** 代理设置 */
  agent?: { hideSecrets?: boolean };
  /** 模型 provider 设置 */
  models?: { providers?: unknown };
}

/** 缓存条目 */
interface RestoreCacheEntry {
  /** 模式与密钥签名 */
  signature: string;
  /** 还原函数 */
  restore: SecretRestoreFn;
}

/** 模块级缓存（设置未变化时复用同一占位密钥与映射） */
let cache: RestoreCacheEntry | null = null;

/** 收集 settings 中全部 provider 的凭证值 */
function collectConfiguredProviderSecrets(snapshot: SecretRestoreSnapshot | undefined): string[] {
  const providers = Array.isArray(snapshot?.models?.providers)
    ? (snapshot.models.providers as Array<Record<string, unknown>>)
    : [];
  const values: string[] = [];
  for (const provider of providers) {
    if (typeof provider.apiKey === 'string') {
      values.push(provider.apiKey);
    }
    for (const key of ['codexAuth', 'oauthAuth'] as const) {
      const auth = provider[key];
      if (!auth || typeof auth !== 'object') {
        continue;
      }
      const record = auth as Record<string, unknown>;
      for (const field of ['accessToken', 'refreshToken', 'idToken'] as const) {
        if (typeof record[field] === 'string') {
          values.push(record[field]);
        }
      }
    }
  }
  return values;
}

/** 读取当前设置快照 */
function readSnapshot(): SecretRestoreSnapshot | undefined {
  try {
    return getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | SecretRestoreSnapshot
      | undefined;
  } catch {
    return undefined;
  }
}

/** 密钥集签名（模式 + 条目值） */
function secretSignature(mode: string, secrets: readonly SecretEntry[]): string {
  return `${mode}\u0000${secrets.map((entry) => entry.value).join('\u0001')}`;
}

/**
 * 构建显示链还原函数。
 *
 * @returns 还原函数；关闭态、无密钥或构建失败返回 null
 */
export async function createRuntimeSecretRestorer(): Promise<SecretRestoreFn | null> {
  const snapshot = readSnapshot();
  const mode = resolveSecretTransformSetting(undefined, {
    hideSecrets: snapshot?.agent?.hideSecrets === true,
  });
  if (mode === 'off') {
    return null;
  }
  const secrets = mergeSecretEntries(
    collectSecretEntries(collectConfiguredProviderSecrets(snapshot), 'provider-secret'),
    collectEnvironmentSecretEntries(),
  );
  if (secrets.length === 0) {
    return null;
  }
  const signature = secretSignature(mode, secrets);
  if (cache && cache.signature === signature) {
    return cache.restore;
  }
  try {
    const key = (await loadOrCreatePlaceholderKey(path.join(app.getPath('userData'), 'secrets'))).key;
    const obfuscator = createSecretObfuscator({
      mode,
      secrets,
      redactPrefixes: true,
      key,
    });
    const restore: SecretRestoreFn = (text) => obfuscator.restore(text);
    cache = { signature, restore };
    return restore;
  } catch {
    return null;
  }
}

/** 清空还原器缓存（测试用） */
export function clearRuntimeSecretRestorerCacheForTests(): void {
  cache = null;
}
