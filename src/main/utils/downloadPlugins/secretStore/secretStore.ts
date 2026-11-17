import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { createSecretCipher } from './secretCipher';
import {
  DEFAULT_SECRET_MAX_KEYS,
  DEFAULT_SECRET_MAX_KEY_LENGTH,
  DEFAULT_SECRET_MAX_VALUE_BYTES,
  SECRET_FILE,
  SecretStoreError,
  type PluginSecretStore,
  type SecretCipher,
  type SecretFile,
  type SecretStoreOptions,
} from './secretTypes';

export {
  DEFAULT_SECRET_MAX_KEYS,
  DEFAULT_SECRET_MAX_KEY_LENGTH,
  DEFAULT_SECRET_MAX_VALUE_BYTES,
  SecretStoreError,
};
export type {
  PluginSecretStore,
  SecretCipher,
  SecretStoreOptions,
};

/** 密钥键格式 */
const SECRET_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

/**
 * 读取密钥文件
 * @param filePath 文件路径
 * @returns 密钥文件结构
 */
const loadSecretFile = (filePath: string): SecretFile => {
  if (!existsSync(filePath)) {
    return { version: 1, entries: {} };
  }
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('bad shape');
    }
    const rawEntries = (parsed as { entries?: unknown }).entries;
    if (!rawEntries || typeof rawEntries !== 'object') {
      return { version: 1, entries: {} };
    }
    const entries: Record<string, string> = {};
    Object.entries(rawEntries as Record<string, unknown>).forEach(
      ([key, value]) => {
        if (typeof value === 'string') {
          entries[key] = value;
        }
      },
    );
    return { version: 1, entries };
  } catch {
    throw new SecretStoreError('secret.store_corrupt', '密钥存储文件损坏');
  }
};

/**
 * 原子写入密钥文件
 * @param filePath 文件路径
 * @param data 密钥文件结构
 */
const saveSecretFile = (filePath: string, data: SecretFile): void => {
  const directory = path.dirname(filePath);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const temporary = path.join(directory, `.secrets-${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, JSON.stringify(data), {
      flag: 'wx',
      mode: 0o600,
    });
    renameSync(temporary, filePath);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
};

/**
 * 创建插件密钥存储
 * @param options 存储参数
 * @returns 密钥存储接口
 */
export const createSecretStore = (
  options: SecretStoreOptions,
): PluginSecretStore => {
  const root = path.resolve(options.root);
  const maxKeys = options.maxKeys ?? DEFAULT_SECRET_MAX_KEYS;
  const maxKeyLength =
    options.maxKeyLength ?? DEFAULT_SECRET_MAX_KEY_LENGTH;
  const maxValueBytes = options.maxValueBytes ?? DEFAULT_SECRET_MAX_VALUE_BYTES;
  const filePath = path.join(root, SECRET_FILE);
  let resolved = false;
  let cipher: SecretCipher | null = null;

  /** 延迟解析加密后端 */
  const getCipher = (): SecretCipher | null => {
    if (!resolved) {
      cipher = options.cipher ?? createSecretCipher(root, filePath);
      resolved = true;
    }
    return cipher;
  };

  /** 校验键名 */
  const assertKey = (key: string): void => {
    if (
      typeof key !== 'string' ||
      key.length === 0 ||
      key.length > maxKeyLength ||
      !SECRET_KEY_PATTERN.test(key)
    ) {
      throw new SecretStoreError('secret.invalid_key', '密钥键名不合法');
    }
  };

  /** 读取可用加密后端 */
  const requireCipher = (): SecretCipher => {
    const current = getCipher();
    if (!current || !current.available()) {
      throw new SecretStoreError('secret.unavailable', '密钥加密后端不可用');
    }
    return current;
  };

  return {
    available(): boolean {
      const current = getCipher();
      return Boolean(current?.available());
    },

    async get(key: string): Promise<string | null> {
      assertKey(key);
      const active = requireCipher();
      const token = loadSecretFile(filePath).entries[key];
      if (token === undefined) {
        return null;
      }
      return active.decrypt(token);
    },

    async set(key: string, value: string): Promise<void> {
      assertKey(key);
      if (typeof value !== 'string') {
        throw new SecretStoreError('secret.invalid_value', '密钥值必须为字符串');
      }
      if (Buffer.byteLength(value, 'utf8') > maxValueBytes) {
        throw new SecretStoreError(
          'secret.value_too_large',
          '密钥值超过大小上限',
        );
      }
      const current = loadSecretFile(filePath);
      if (
        current.entries[key] === undefined &&
        Object.keys(current.entries).length >= maxKeys
      ) {
        throw new SecretStoreError('secret.too_many_keys', '密钥数量超过上限');
      }
      current.entries[key] = requireCipher().encrypt(value);
      saveSecretFile(filePath, current);
    },

    async delete(key: string): Promise<boolean> {
      assertKey(key);
      const current = loadSecretFile(filePath);
      if (current.entries[key] === undefined) {
        return false;
      }
      delete current.entries[key];
      saveSecretFile(filePath, current);
      return true;
    },

    async list(): Promise<string[]> {
      return Object.keys(loadSecretFile(filePath).entries).sort();
    },
  };
};
