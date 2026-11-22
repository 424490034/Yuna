import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { getElectronRuntime } from '../../electronRuntime';
import {
  AES_KEY_BYTES,
  AES_NONCE_BYTES,
  AES_PREFIX,
  LOCKBOX_FILE,
  SAFE_PREFIX,
  SecretStoreError,
  type SecretCipher,
} from './secretTypes';

// Headless 进程没有 Electron，安全存储能力按需获取
const { safeStorage } = getElectronRuntime() as typeof import('electron');

/** 安全存储最小接口 */
interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plaintext: string): Buffer;
  decryptString(buffer: Buffer): string;
}

/**
 * 读取系统安全存储
 * @returns 可用时返回安全存储
 */
const readSafeStorage = (): SafeStorageLike | null => {
  const candidate = safeStorage as unknown as SafeStorageLike | undefined;
  try {
    if (candidate && candidate.isEncryptionAvailable()) {
      return candidate;
    }
  } catch {
    return null;
  }
  return null;
};

/**
 * 读取或创建本机密钥文件
 * @param root 存储根目录
 * @returns 密钥字节，失败返回 null
 */
const readOrCreateLockbox = (root: string): Buffer | null => {
  try {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    const lockboxPath = path.join(root, LOCKBOX_FILE);
    if (existsSync(lockboxPath)) {
      const key = readFileSync(lockboxPath);
      return key.byteLength === AES_KEY_BYTES ? key : null;
    }
    const key = randomBytes(AES_KEY_BYTES);
    try {
      writeFileSync(lockboxPath, key, { flag: 'wx', mode: 0o600 });
      return key;
    } catch {
      const existing = readFileSync(lockboxPath);
      return existing.byteLength === AES_KEY_BYTES ? existing : null;
    }
  } catch {
    return null;
  }
};

/**
 * 创建系统安全存储加密后端
 * @param storage 系统安全存储
 * @returns 加密后端
 */
const createSafeCipher = (storage: SafeStorageLike): SecretCipher => ({
  available: () => true,
  encrypt(plaintext: string): string {
    return `${SAFE_PREFIX}${storage.encryptString(plaintext).toString('base64')}`;
  },
  decrypt(token: string): string {
    if (!token.startsWith(SAFE_PREFIX)) {
      throw new SecretStoreError('secret.decrypt_failed', '密钥解密失败');
    }
    try {
      const buffer = Buffer.from(token.slice(SAFE_PREFIX.length), 'base64');
      return storage.decryptString(buffer);
    } catch {
      throw new SecretStoreError('secret.decrypt_failed', '密钥解密失败');
    }
  },
});

/**
 * 创建本机密钥文件加密后端
 * @param root 存储根目录
 * @returns 加密后端或 null
 */
const createFileCipher = (root: string): SecretCipher | null => {
  const key = readOrCreateLockbox(root);
  if (!key) {
    return null;
  }
  return {
    available: () => true,
    encrypt(plaintext: string): string {
      const nonce = randomBytes(AES_NONCE_BYTES);
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      const ciphertext = Buffer.concat([
        cipher.update(plaintext, 'utf8'),
        cipher.final(),
      ]);
      const tag = cipher.getAuthTag();
      return `${AES_PREFIX}${nonce.toString('base64')}:${tag.toString(
        'base64',
      )}:${ciphertext.toString('base64')}`;
    },
    decrypt(token: string): string {
      if (!token.startsWith(AES_PREFIX)) {
        throw new SecretStoreError('secret.decrypt_failed', '密钥解密失败');
      }
      const parts = token.slice(AES_PREFIX.length).split(':');
      if (parts.length !== 3) {
        throw new SecretStoreError('secret.decrypt_failed', '密钥解密失败');
      }
      try {
        const nonce = Buffer.from(parts[0], 'base64');
        const tag = Buffer.from(parts[1], 'base64');
        const ciphertext = Buffer.from(parts[2], 'base64');
        if (nonce.byteLength !== AES_NONCE_BYTES) {
          throw new Error('bad nonce');
        }
        const decipher = createDecipheriv('aes-256-gcm', key, nonce);
        decipher.setAuthTag(tag);
        return Buffer.concat([
          decipher.update(ciphertext),
          decipher.final(),
        ]).toString('utf8');
      } catch {
        throw new SecretStoreError('secret.decrypt_failed', '密钥解密失败');
      }
    },
  };
};

/**
 * 判断密钥文件是否包含指定前缀的密文
 * @param filePath 密钥文件
 * @param prefix 密文前缀
 * @returns 是否存在
 */
const usesPrefix = (filePath: string, prefix: string): boolean => {
  if (!existsSync(filePath)) {
    return false;
  }
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as {
      entries?: Record<string, unknown>;
    };
    return Object.values(parsed.entries ?? {}).some(
      (value) => typeof value === 'string' && value.startsWith(prefix),
    );
  } catch {
    return false;
  }
};

/**
 * 创建加密后端，优先沿用已有密文对应的后端
 * @param root 存储根目录
 * @param filePath 密钥文件
 * @returns 加密后端或 null
 */
export const createSecretCipher = (
  root: string,
  filePath: string,
): SecretCipher | null => {
  if (usesPrefix(filePath, SAFE_PREFIX)) {
    const storage = readSafeStorage();
    return storage ? createSafeCipher(storage) : null;
  }
  if (
    usesPrefix(filePath, AES_PREFIX) ||
    existsSync(path.join(root, LOCKBOX_FILE))
  ) {
    return createFileCipher(root);
  }
  const storage = readSafeStorage();
  if (storage) {
    return createSafeCipher(storage);
  }
  return createFileCipher(root);
};
