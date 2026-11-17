/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createSecretStore,
  SecretStoreError,
  type PluginSecretStore,
  type SecretCipher,
} from '../secretStore/secretStore';

/** 创建临时根目录 */
const createRoot = (): Promise<string> =>
  fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-secret-store-'));

/** 创建不可用加密后端 */
const createFailingCipher = (): SecretCipher => ({
  available: () => false,
  encrypt: () => {
    throw new SecretStoreError('secret.unavailable', '加密后端不可用');
  },
  decrypt: () => {
    throw new SecretStoreError('secret.unavailable', '加密后端不可用');
  },
});

/** 创建存储实例 */
const createStore = (
  root: string,
  options: {
    cipher?: SecretCipher;
    maxKeys?: number;
    maxKeyLength?: number;
    maxValueBytes?: number;
  } = {},
): PluginSecretStore => createSecretStore({ root, ...options });

describe('插件密钥存储', () => {
  let root = '';
  let store: PluginSecretStore;

  beforeEach(async () => {
    root = await createRoot();
    store = createStore(root);
  });

  afterEach(async () => {
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('写入、读取与删除密钥', async () => {
    await store.set('api.token', 'top-secret-value');
    await expect(store.get('api.token')).resolves.toBe('top-secret-value');
    await expect(store.get('missing')).resolves.toBeNull();
    await expect(store.delete('api.token')).resolves.toBe(true);
    await expect(store.delete('api.token')).resolves.toBe(false);
    await expect(store.get('api.token')).resolves.toBeNull();
  });

  it('list 只返回键名', async () => {
    await store.set('b.key', 'value-b');
    await store.set('a.key', 'value-a');
    await expect(store.list()).resolves.toEqual(['a.key', 'b.key']);
  });

  it('校验键格式、数量与值大小', async () => {
    await expect(store.set('', 'x')).rejects.toBeInstanceOf(SecretStoreError);
    await expect(store.set('../escape', 'x')).rejects.toBeInstanceOf(
      SecretStoreError,
    );
    await expect(store.set('a'.repeat(129), 'x')).rejects.toMatchObject({
      code: 'secret.invalid_key',
    });

    const limited = createStore(root, {
      maxKeys: 2,
      maxValueBytes: 8,
    });
    await expect(limited.set('k1', 'x'.repeat(9))).rejects.toMatchObject({
      code: 'secret.value_too_large',
    });
    await limited.set('k1', '1');
    await limited.set('k2', '2');
    await expect(limited.set('k3', '3')).rejects.toMatchObject({
      code: 'secret.too_many_keys',
    });
  });

  it('密文落盘且不出现明文', async () => {
    const secretValue = 'plaintext-should-never-appear';
    await store.set('token', secretValue);
    const files = await fsp.readdir(root);
    expect(files).toContain('secrets.json');
    for (const file of files) {
      const raw = await fsp.readFile(path.join(root, file), 'utf8');
      expect(raw).not.toContain(secretValue);
      expect(raw).not.toContain(Buffer.from(secretValue).toString('base64'));
    }
  });

  it('跨实例可解密且原子写入不残留临时文件', async () => {
    await store.set('token', 'round-trip');
    const reopened = createStore(root);
    await expect(reopened.get('token')).resolves.toBe('round-trip');
    const files = await fsp.readdir(root);
    expect(files.some((file) => file.includes('.tmp'))).toBe(false);
  });

  it('检测被篡改的密文', async () => {
    await store.set('token', 'original');
    const filePath = path.join(root, 'secrets.json');
    const raw = JSON.parse(await fsp.readFile(filePath, 'utf8')) as {
      entries: Record<string, string>;
    };
    const token = raw.entries.token;
    const last = token.slice(-1);
    raw.entries.token = `${token.slice(0, -1)}${last === 'A' ? 'B' : 'A'}`;
    await fsp.writeFile(filePath, JSON.stringify(raw), 'utf8');
    const reopened = createStore(root);
    await expect(reopened.get('token')).rejects.toMatchObject({
      code: 'secret.decrypt_failed',
    });
  });

  it('加密后端缺失时拒绝读写', async () => {
    const failing = createStore(root, { cipher: createFailingCipher() });
    expect(failing.available()).toBe(false);
    await expect(failing.set('token', 'x')).rejects.toMatchObject({
      code: 'secret.unavailable',
    });
    await expect(failing.get('token')).rejects.toMatchObject({
      code: 'secret.unavailable',
    });
  });

  it('错误信息不泄漏密钥内容', async () => {
    await store.set('token', 'leak-check-value');
    const filePath = path.join(root, 'secrets.json');
    const raw = JSON.parse(await fsp.readFile(filePath, 'utf8')) as {
      entries: Record<string, string>;
    };
    raw.entries.token = 'aesgcm:bad:bad:bad';
    await fsp.writeFile(filePath, JSON.stringify(raw), 'utf8');
    const reopened = createStore(root);
    let caught: unknown;
    try {
      await reopened.get('token');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).not.toContain('leak-check-value');
  });
});
