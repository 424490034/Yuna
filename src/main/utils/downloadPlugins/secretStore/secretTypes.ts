/** 默认最大键数量 */
export const DEFAULT_SECRET_MAX_KEYS = 128;

/** 默认最大键名长度 */
export const DEFAULT_SECRET_MAX_KEY_LENGTH = 128;

/** 默认最大值字节数 */
export const DEFAULT_SECRET_MAX_VALUE_BYTES = 16 * 1024;

/** 密钥文件名 */
export const SECRET_FILE = 'secrets.json';

/** 本机密钥文件名 */
export const LOCKBOX_FILE = 'key.lockbox';

/** 安全存储前缀 */
export const SAFE_PREFIX = 'safe:';

/** 加密文件前缀 */
export const AES_PREFIX = 'aesgcm:';

/** AES-GCM 密钥长度 */
export const AES_KEY_BYTES = 32;

/** AES-GCM nonce 长度 */
export const AES_NONCE_BYTES = 12;

/** 密钥存储错误 */
export class SecretStoreError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'SecretStoreError';
    this.code = code;
  }
}

/** 加密后端接口 */
export interface SecretCipher {
  available(): boolean;
  encrypt(plaintext: string): string;
  decrypt(token: string): string;
}

/** 插件密钥存储接口 */
export interface PluginSecretStore {
  available(): boolean;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<boolean>;
  list(): Promise<string[]>;
}

/** 密钥存储参数 */
export interface SecretStoreOptions {
  root: string;
  cipher?: SecretCipher;
  maxKeys?: number;
  maxKeyLength?: number;
  maxValueBytes?: number;
}

/** 密钥文件结构 */
export interface SecretFile {
  version: 1;
  entries: Record<string, string>;
}
