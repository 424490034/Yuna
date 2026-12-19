/**
 * 网关 API Key 自动生成与持久化
 *
 * 修复 fail-closed 矛盾：此前 auth 中间件与 settingsBuilder 均只读
 * GATEWAY_API_KEY 环境变量，而全仓库无该变量的赋值点，导致网关模式
 * 默认全部 401。本模块统一 key 来源：优先复用环境变量，否则读取持久化
 * key，仍无则自动生成并持久化，保证中间件校验与 CLI env 注入同域。
 */

import { randomUUID } from 'crypto';
import { safeStorage } from 'electron';
import { store } from '../../nodeServer/store/basicsModel';
import { StoreStorageKey } from '../../../consts';
import { aiLogger } from '../../logger';

// info 自动生成网关 API Key 的持久化 key（独立于 ApiKeyManager 的哈希存储）
const AUTO_API_KEY_STORE_KEY = StoreStorageKey.GatewayAutoApiKeyStore;

// info 网关 API Key 前缀（与 nodeServer ApiKeyManager 生成规则保持一致）
const GATEWAY_API_KEY_PREFIX = 'sk-yuna-';

// info safeStorage 是否可用（app ready 后且系统支持）
function isSafeStorageAvailable(): boolean {
  try {
    return typeof safeStorage !== 'undefined' && safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

// info 加密 key 后持久化（返回 base64），safeStorage 不可用/失败时降级明文并告警
function encryptKey(rawKey: string): string {
  if (!rawKey) return '';
  if (!isSafeStorageAvailable()) {
    aiLogger.warn('[GatewayApiKeyStore] safeStorage 不可用，网关 API Key 以明文持久化');
    return rawKey;
  }
  try {
    return safeStorage.encryptString(rawKey).toString('base64');
  } catch (error) {
    aiLogger.warn('[GatewayApiKeyStore] safeStorage 加密失败，网关 API Key 以明文持久化', error);
    return rawKey;
  }
}

// info 解密持久化的 key，不可用或非加密格式则原样返回（兼容旧明文数据）
function decryptKey(cipher: string): string {
  if (!cipher) return '';
  if (!isSafeStorageAvailable()) return cipher;
  try {
    return safeStorage.decryptString(Buffer.from(cipher, 'base64'));
  } catch {
    // info 解密失败可能是明文旧数据，原样返回
    return cipher;
  }
}

// info 读取持久化的网关 API Key
function loadPersistedKey(): string {
  return decryptKey(store.get<string>(AUTO_API_KEY_STORE_KEY) ?? '');
}

// info 生成并持久化新的网关 API Key（经 safeStorage 加密落盘）
function generateAndPersistKey(): string {
  const rawKey = `${GATEWAY_API_KEY_PREFIX}${randomUUID().replace(/-/g, '')}`;
  store.set(AUTO_API_KEY_STORE_KEY, encryptKey(rawKey));
  return rawKey;
}

/**
 * 确保网关 API Key 可用并同步到 process.env.GATEWAY_API_KEY：
 * 1. 环境变量已配置则直接复用（用户手动覆盖优先）
 * 2. 否则读取持久化 key
 * 3. 仍无则自动生成并持久化
 * 幂等且同步，可安全地在中间件与运行时解析中重复调用。
 */
export function ensureGatewayApiKey(): string {
  const envKey = process.env.GATEWAY_API_KEY;
  if (envKey) {
    return envKey;
  }

  const persisted = loadPersistedKey();
  if (persisted) {
    process.env.GATEWAY_API_KEY = persisted;
    return persisted;
  }

  const generated = generateAndPersistKey();
  process.env.GATEWAY_API_KEY = generated;
  return generated;
}
