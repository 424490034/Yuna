import { v4 as uuidv4 } from 'uuid';
import { createHash, timingSafeEqual } from 'crypto';
import { store } from '../../store/basicsModel';
import type { ApiKeyCreateInput, ApiKeyCreateResult, ApiKeyVerifyResult, ApiKeyInfo } from './types';
import { StoreStorageKey } from '../../../../consts';

// info API Key 存储 key
const API_KEYS_STORE_KEY = StoreStorageKey.GatewayApiKeysStore;

// info API Key 管理器
class ApiKeyManager {
  // info 内存缓存
  private keys: Map<string, {
    keyId: string;
    hashedKey: string;
    name: string;
    rateLimitPerMinute: number;
    createdAt: number;
    expiresAt?: number;
    revoked: boolean;
    lastUsedAt?: number;
  }> = new Map();

  // info 初始化
  init(): void {
    const stored = store.get<Array<{
      keyId: string;
      hashedKey: string;
      name: string;
      rateLimitPerMinute: number;
      createdAt: number;
      expiresAt?: number;
      revoked: boolean;
      lastUsedAt?: number;
    }>>(API_KEYS_STORE_KEY as StoreStorageKey);

    if (stored && Array.isArray(stored)) {
      for (const key of stored) {
        this.keys.set(key.keyId, key);
      }
    }
  }

  // info 持久化
  private persist(): void {
    const data = Array.from(this.keys.values());
    store.set(API_KEYS_STORE_KEY, data);
  }

  // info 对 key 进行 SHA-256 哈希
  private hashKey(rawKey: string): string {
    return createHash('sha256').update(rawKey).digest('hex');
  }

  // info 生成新 API Key
  create(input: ApiKeyCreateInput): ApiKeyCreateResult {
    const keyId = `key-${uuidv4().slice(0, 8)}`;
    const rawKey = `sk-yuan-${uuidv4().replace(/-/g, '')}`;
    const hashedKey = this.hashKey(rawKey);

    const now = Date.now();
    this.keys.set(keyId, {
      keyId,
      hashedKey,
      name: input.name,
      rateLimitPerMinute: input.rateLimitPerMinute,
      createdAt: now,
      expiresAt: input.expiresAt,
      revoked: false,
    });

    this.persist();

    return {
      keyId,
      rawKey,
      name: input.name,
      createdAt: now,
    };
  }

  // info 校验 API Key（时序安全比较）
  verify(rawKey: string): ApiKeyVerifyResult | null {
    // info 支持 Bearer 前缀
    const cleanKey = rawKey.startsWith('Bearer ') ? rawKey.slice(7) : rawKey;

    const hashedKey = this.hashKey(cleanKey);
    const hashedKeyBuf = Buffer.from(hashedKey, 'hex');

    for (const [, keyData] of this.keys) {
      const storedKeyBuf = Buffer.from(keyData.hashedKey, 'hex');

      // info 时序安全比较（防止时序攻击）
      if (hashedKeyBuf.length === storedKeyBuf.length && timingSafeEqual(hashedKeyBuf, storedKeyBuf)) {
        // info 检查是否已吊销
        if (keyData.revoked) {
          return {
            keyId: keyData.keyId,
            valid: false,
            rateLimitPerMinute: 0,
          };
        }

        // info 检查是否过期
        if (keyData.expiresAt && keyData.expiresAt < Date.now()) {
          return {
            keyId: keyData.keyId,
            valid: false,
            rateLimitPerMinute: 0,
          };
        }

        // info 更新最后使用时间
        keyData.lastUsedAt = Date.now();
        this.persist();

        return {
          keyId: keyData.keyId,
          valid: true,
          rateLimitPerMinute: keyData.rateLimitPerMinute,
        };
      }
    }

    return null;
  }

  // info 吊销 API Key
  revoke(keyId: string): void {
    const keyData = this.keys.get(keyId);
    if (keyData) {
      keyData.revoked = true;
      this.persist();
    }
  }

  // info 列出所有 API Key
  list(): ApiKeyInfo[] {
    return Array.from(this.keys.values()).map((keyData) => ({
      keyId: keyData.keyId,
      name: keyData.name,
      rateLimitPerMinute: keyData.rateLimitPerMinute,
      createdAt: keyData.createdAt,
      expiresAt: keyData.expiresAt,
      revoked: keyData.revoked,
      lastUsedAt: keyData.lastUsedAt,
    }));
  }
}

// info 单例导出
export const apiKeyManager = new ApiKeyManager();