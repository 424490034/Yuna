// info MCP OAuth Token 持久化
// info 使用 electron-store 按 serverUrlHash 存储,token 经 safeStorage 加密

import { safeStorage } from 'electron';
import { store } from '../../../nodeServer/store/basicsModel';
import { StoreStorageKey } from '../../../../consts';
import type {
  OAuthClientInformation,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import type { IOAuthStorage, OAuthAuthResourceHint, OAuthStorageData } from './types';

// info OAuth 存储前缀
const OAUTH_STORAGE_PREFIX = 'mcp_oauth_';

// info 完整存储 key
function storageKey(serverUrlHash: string): string {
  return `${OAUTH_STORAGE_PREFIX}${serverUrlHash}`;
}

// info safeStorage 是否可用(app ready 后且系统支持)
function isSafeStorageAvailable(): boolean {
  try {
    return typeof safeStorage !== 'undefined' && safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

// info 加密字符串(返回 base64),不可用则返回明文
function encryptString(plain: string): string {
  if (!plain) return '';
  if (!isSafeStorageAvailable()) return plain;
  try {
    return safeStorage.encryptString(plain).toString('base64');
  } catch {
    return plain;
  }
}

// info 解密字符串(返回明文),不可用或非加密格式则原样返回
function decryptString(cipher: string): string {
  if (!cipher) return '';
  if (!isSafeStorageAvailable()) return cipher;
  try {
    return safeStorage.decryptString(Buffer.from(cipher, 'base64'));
  } catch {
    // info 解密失败可能是明文旧数据,原样返回
    return cipher;
  }
}

// info 序列化存储数据(token 加密)
function serializeData(data: OAuthStorageData): Record<string, unknown> {
  return {
    ...data,
    tokens: data.tokens ? encryptString(JSON.stringify(data.tokens)) : undefined,
    codeVerifier: data.codeVerifier ? encryptString(data.codeVerifier) : undefined,
  } as Record<string, unknown>;
}

// info 反序列化存储数据(token 解密)
function deserializeData(saved: Record<string, unknown>): OAuthStorageData {
  const result: OAuthStorageData = {
    lastUpdated: typeof saved.lastUpdated === 'number' ? saved.lastUpdated : 0,
  };
  if (saved.clientInfo) {
    result.clientInfo = saved.clientInfo as OAuthClientInformation;
  }
  if (saved.tokens && typeof saved.tokens === 'string') {
    try {
      result.tokens = JSON.parse(decryptString(saved.tokens)) as OAuthTokens;
    } catch {
      // info 解析失败忽略
    }
  }
  if (saved.codeVerifier && typeof saved.codeVerifier === 'string') {
    result.codeVerifier = decryptString(saved.codeVerifier);
  }
  if (saved.authResourceHint && typeof saved.authResourceHint === 'object') {
    const hint = saved.authResourceHint as Record<string, unknown>;
    const normalized: OAuthAuthResourceHint = {};
    if (typeof hint.resourceMetadataUrl === 'string' && hint.resourceMetadataUrl.trim()) {
      normalized.resourceMetadataUrl = hint.resourceMetadataUrl.trim();
    }
    if (typeof hint.scope === 'string' && hint.scope.trim()) {
      normalized.scope = hint.scope.trim();
    }
    if (normalized.resourceMetadataUrl || normalized.scope) {
      result.authResourceHint = normalized;
    }
  }
  return result;
}

// info electron-store 实现的 OAuth 存储(token safeStorage 加密)
export class ElectronOAuthStorage implements IOAuthStorage {
  private serverUrlHash: string;

  constructor(serverUrlHash: string) {
    this.serverUrlHash = serverUrlHash;
  }

  private getData(): OAuthStorageData {
    const key = storageKey(this.serverUrlHash);
    const saved = store.get<Record<string, unknown>>(key as StoreStorageKey) as Record<string, unknown> | undefined;
    if (saved && typeof saved === 'object' && typeof saved.lastUpdated === 'number') {
      return deserializeData(saved);
    }
    return { lastUpdated: 0 };
  }

  private saveData(data: OAuthStorageData): void {
    const key = storageKey(this.serverUrlHash);
    store.set(key as StoreStorageKey, serializeData(data));
  }

  async getClientInformation(): Promise<OAuthClientInformation | undefined> {
    return this.getData().clientInfo;
  }

  async saveClientInformation(info: OAuthClientInformation | undefined): Promise<void> {
    const data = this.getData();
    data.clientInfo = info;
    data.lastUpdated = Date.now();
    this.saveData(data);
  }

  async getTokens(): Promise<OAuthTokens | undefined> {
    return this.getData().tokens;
  }

  async saveTokens(tokens: OAuthTokens | undefined): Promise<void> {
    const data = this.getData();
    data.tokens = tokens;
    data.lastUpdated = Date.now();
    this.saveData(data);
  }

  async getCodeVerifier(): Promise<string> {
    const data = this.getData();
    return data.codeVerifier || '';
  }

  async saveCodeVerifier(codeVerifier: string): Promise<void> {
    const data = this.getData();
    data.codeVerifier = codeVerifier;
    data.lastUpdated = Date.now();
    this.saveData(data);
  }

  async getAuthResourceHint(): Promise<OAuthAuthResourceHint | undefined> {
    return this.getData().authResourceHint;
  }

  async saveAuthResourceHint(hint: OAuthAuthResourceHint | undefined): Promise<void> {
    const data = this.getData();
    if (hint && (hint.resourceMetadataUrl || hint.scope)) {
      data.authResourceHint = hint;
    } else {
      delete data.authResourceHint;
    }
    data.lastUpdated = Date.now();
    this.saveData(data);
  }

  async clear(): Promise<void> {
    const key = storageKey(this.serverUrlHash);
    store.delete(key as StoreStorageKey);
  }
}
