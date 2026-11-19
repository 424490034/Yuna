import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import type { PluginSecretStore } from '../../../main/utils/downloadPlugins/secretStore/secretStore';

/** 最大密钥数量 */
const MAX_KEYS = 128;

/** 密钥名最大长度 */
const MAX_KEY_LENGTH = 128;

/** 密钥值最大字节数 */
const MAX_VALUE_BYTES = 16 * 1024;

/** AES 密钥长度 */
const KEY_BYTES = 32;

/** AES-GCM nonce 长度 */
const NONCE_BYTES = 12;

/** 密钥名格式 */
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

/** 密钥文件名 */
const KEY_FILE = 'secret.key';

/** 密钥密文文件名 */
const SECRET_FILE = 'secrets.json';

/** 密钥文件结构 */
interface SecretFile {
  /** 结构版本 */
  version: 1;
  /** 密文映射 */
  entries: Record<string, string>;
}

/** 读取或创建本机密钥 */
const loadKey = (root: string): Buffer => {
  const keyPath = path.join(root, KEY_FILE);
  if (existsSync(keyPath)) {
    const key = readFileSync(keyPath);
    if (key.length !== KEY_BYTES) {
      throw new Error('插件密钥文件损坏');
    }
    return key;
  }
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const key = randomBytes(KEY_BYTES);
  writeFileSync(keyPath, key, { mode: 0o600, flag: 'wx' });
  return key;
};

/** 读取密文文件 */
const loadSecrets = (root: string): SecretFile => {
  const file = path.join(root, SECRET_FILE);
  if (!existsSync(file)) {
    return { version: 1, entries: {} };
  }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    if (
      typeof raw !== 'object' ||
      raw === null ||
      (raw as { version?: unknown }).version !== 1 ||
      typeof (raw as { entries?: unknown }).entries !== 'object' ||
      (raw as { entries?: unknown }).entries === null
    ) {
      return { version: 1, entries: {} };
    }
    const entries: Record<string, string> = {};
    Object.entries(
      (raw as { entries: Record<string, unknown> }).entries,
    ).forEach(([key, value]) => {
      if (typeof value === 'string') {
        entries[key] = value;
      }
    });
    return { version: 1, entries };
  } catch {
    throw new Error('插件密钥存储文件损坏');
  }
};

/** 原子写入密文文件 */
const saveSecrets = (root: string, data: SecretFile): void => {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const file = path.join(root, SECRET_FILE);
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(data), {
    encoding: 'utf8',
    mode: 0o600,
  });
  renameSync(temporary, file);
};

/** 校验密钥名 */
const assertKey = (key: string): void => {
  if (
    typeof key !== 'string' ||
    key.length === 0 ||
    key.length > MAX_KEY_LENGTH ||
    !KEY_PATTERN.test(key)
  ) {
    throw new Error('密钥名称不合法');
  }
};

/**
 * 创建 Headless 插件密钥存储
 * @param root 存储根目录
 * @returns 密钥存储
 */
export const createHeadlessSecretStore = (root: string): PluginSecretStore => {
  let key: Buffer | null = null;
  const getKey = (): Buffer => {
    if (!key) {
      key = loadKey(root);
    }
    return key;
  };
  return {
    available(): boolean {
      try {
        getKey();
        return true;
      } catch {
        return false;
      }
    },
    async get(name: string): Promise<string | null> {
      assertKey(name);
      const token = loadSecrets(root).entries[name];
      if (token === undefined) {
        return null;
      }
      const [version, ivText, tagText, dataText] = token.split(':');
      if (
        version !== 'v1' ||
        !ivText ||
        !tagText ||
        dataText === undefined
      ) {
        throw new Error('密钥密文格式不合法');
      }
      const decipher = createDecipheriv(
        'aes-256-gcm',
        getKey(),
        Buffer.from(ivText, 'base64'),
      );
      decipher.setAuthTag(Buffer.from(tagText, 'base64'));
      const plain = Buffer.concat([
        decipher.update(Buffer.from(dataText, 'base64')),
        decipher.final(),
      ]);
      return plain.toString('utf8');
    },
    async set(name: string, value: string): Promise<void> {
      assertKey(name);
      if (typeof value !== 'string') {
        throw new Error('密钥值必须为字符串');
      }
      if (Buffer.byteLength(value, 'utf8') > MAX_VALUE_BYTES) {
        throw new Error('密钥值超过大小限制');
      }
      const data = loadSecrets(root);
      if (
        data.entries[name] === undefined &&
        Object.keys(data.entries).length >= MAX_KEYS
      ) {
        throw new Error('密钥数量超过限制');
      }
      const iv = randomBytes(NONCE_BYTES);
      const cipher = createCipheriv('aes-256-gcm', getKey(), iv);
      const encrypted = Buffer.concat([
        cipher.update(value, 'utf8'),
        cipher.final(),
      ]);
      data.entries[name] = [
        'v1',
        iv.toString('base64'),
        cipher.getAuthTag().toString('base64'),
        encrypted.toString('base64'),
      ].join(':');
      saveSecrets(root, data);
    },
    async delete(name: string): Promise<boolean> {
      assertKey(name);
      const data = loadSecrets(root);
      if (data.entries[name] === undefined) {
        return false;
      }
      delete data.entries[name];
      saveSecrets(root, data);
      return true;
    },
    async list(): Promise<string[]> {
      return Object.keys(loadSecrets(root).entries).sort();
    },
  };
};
