// info MCP OAuth Token 持久化
// info 使用 electron-store 按 serverUrlHash 存储，token/clientInfo 经 safeStorage 加密
// info 加密不可用时只保留进程内存，绝不回退明文落盘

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

// info 加密不可用时的进程内存态（仅本进程可见，不落盘）
const memoryStores = new Map<string, OAuthStorageData>();

// info 加密不可用错误（供上层决定拒绝持久化）
export class OAuthStorageUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OAuthStorageUnavailableError';
  }
}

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

// info 加密字符串(返回 base64)，不可用/失败直接抛错，禁止明文回退
function encryptString(plain: string): string {
  if (!plain) return '';
  if (!isSafeStorageAvailable()) {
    throw new OAuthStorageUnavailableError('safeStorage 不可用，拒绝持久化 OAuth 明文');
  }
  try {
    return safeStorage.encryptString(plain).toString('base64');
  } catch (error) {
    throw new OAuthStorageUnavailableError(
      `safeStorage 加密失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

// info 解密字符串(返回明文)；不可用时仅接受历史明文 JSON，不返回密文乱码
function decryptString(cipher: string): string {
  if (!cipher) return '';
  if (!isSafeStorageAvailable()) {
    throw new OAuthStorageUnavailableError('safeStorage 不可用，无法解密已持久化 OAuth 凭据');
  }
  try {
    return safeStorage.decryptString(Buffer.from(cipher, 'base64'));
  } catch {
    // info 解密失败可能是历史明文旧数据，原样返回供上层解析
    return cipher;
  }
}

// info 序列化存储数据(token/clientInfo/codeVerifier 全部加密)
function serializeData(data: OAuthStorageData): Record<string, unknown> {
  return {
    lastUpdated: data.lastUpdated,
    tokens: data.tokens ? encryptString(JSON.stringify(data.tokens)) : undefined,
    codeVerifier: data.codeVerifier ? encryptString(data.codeVerifier) : undefined,
    clientInfo: data.clientInfo ? encryptString(JSON.stringify(data.clientInfo)) : undefined,
    authResourceHint: data.authResourceHint,
  };
}

// info 解析 clientInfo（密文解密或历史明文对象）
function deserializeClientInfo(saved: unknown): OAuthClientInformation | undefined {
  if (!saved) return undefined;
  if (typeof saved === 'object') {
    return saved as OAuthClientInformation;
  }
  if (typeof saved !== 'string') return undefined;
  try {
    return JSON.parse(decryptString(saved)) as OAuthClientInformation;
  } catch {
    return undefined;
  }
}

// info 反序列化存储数据(token 解密)
function deserializeData(saved: Record<string, unknown>): OAuthStorageData {
  const result: OAuthStorageData = {
    lastUpdated: typeof saved.lastUpdated === 'number' ? saved.lastUpdated : 0,
  };
  const clientInfo = deserializeClientInfo(saved.clientInfo);
  if (clientInfo) {
    result.clientInfo = clientInfo;
  }
  if (saved.tokens && typeof saved.tokens === 'string') {
    try {
      result.tokens = JSON.parse(decryptString(saved.tokens)) as OAuthTokens;
    } catch {
      // info 解析/解密失败忽略
    }
  }
  if (saved.codeVerifier && typeof saved.codeVerifier === 'string') {
    try {
      result.codeVerifier = decryptString(saved.codeVerifier);
    } catch {
      // info 无法解密时保持缺失
    }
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

// info electron-store 实现的 OAuth 存储(token safeStorage 加密，失败关闭)
export class ElectronOAuthStorage implements IOAuthStorage {
  private serverUrlHash: string;

  constructor(serverUrlHash: string) {
    this.serverUrlHash = serverUrlHash;
  }

  private getData(): OAuthStorageData {
    const key = storageKey(this.serverUrlHash);
    const inMemory = memoryStores.get(key);
    if (inMemory) {
      return inMemory;
    }
    // info 加密不可用时拒绝读取持久化数据（避免误用无法校验的凭据）
    if (!isSafeStorageAvailable()) {
      return { lastUpdated: 0 };
    }
    const saved = store.get<Record<string, unknown>>(key as StoreStorageKey) as Record<string, unknown> | undefined;
    if (saved && typeof saved === 'object' && typeof saved.lastUpdated === 'number') {
      return deserializeData(saved);
    }
    return { lastUpdated: 0 };
  }

  private saveData(data: OAuthStorageData): void {
    const key = storageKey(this.serverUrlHash);
    // info 加密不可用时只写内存，禁止明文落盘
    if (!isSafeStorageAvailable()) {
      memoryStores.set(key, data);
      return;
    }
    let serialized: Record<string, unknown>;
    try {
      serialized = serializeData(data);
    } catch {
      memoryStores.set(key, data);
      return;
    }
    store.set(key as StoreStorageKey, serialized);
    memoryStores.delete(key);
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
    memoryStores.delete(key);
    store.delete(key as StoreStorageKey);
  }
}
