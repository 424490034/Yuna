import {
  createFsStorageCapability,
  createSecretCapability,
  type StorageCapabilityHost,
} from '../capabilityStorage';
import type { PluginFsStorage } from '../fsStorage/fsStorage';
import type { PluginSecretStore } from '../secretStore/secretStore';

/** 创建文件存储替身 */
const createFsStorage = (): PluginFsStorage => ({
  exists: jest.fn(async () => true),
  stat: jest.fn(async () => ({
    size: 1,
    isFile: true,
    isDirectory: false,
    mtimeMs: 1,
  })),
  read: jest.fn(async () => 'data'),
  write: jest.fn(async () => undefined),
  delete: jest.fn(async () => true),
  rename: jest.fn(async () => undefined),
  mkdir: jest.fn(async () => undefined),
  list: jest.fn(async () => []),
  usage: jest.fn(async () => ({ bytes: 0, files: 0, quotaBytes: 10 })),
});

/** 创建密钥存储替身 */
const createSecretStore = (): PluginSecretStore => ({
  available: () => true,
  get: jest.fn(async () => 'value'),
  set: jest.fn(async () => undefined),
  delete: jest.fn(async () => true),
  list: jest.fn(async () => ['token']),
});

/** 创建能力宿主 */
const createHost = (
  fsStorage: PluginFsStorage,
  secret: PluginSecretStore,
): StorageCapabilityHost => ({
  getFsStorage: () => fsStorage,
  getSecretStore: () => secret,
});

describe('插件存储能力', () => {
  it('未声明读写权限时不暴露能力', () => {
    const host = createHost(createFsStorage(), createSecretStore());
    expect(createFsStorageCapability('p', new Set(), host)).toBeUndefined();
    expect(createSecretCapability('p', new Set(), host)).toBeUndefined();
  });

  it('文件存储读权限不能写入', async () => {
    const fsStorage = createFsStorage();
    const capability = createFsStorageCapability(
      'p',
      new Set(['fs.storage.read']),
      createHost(fsStorage, createSecretStore()),
    );
    await expect(capability?.read('a.txt')).resolves.toBe('data');
    expect(() => capability?.write('a.txt', 'x')).toThrow('未声明该能力');
    expect(() => capability?.delete('a.txt')).toThrow('未声明该能力');
  });

  it('文件存储写权限不能读取', async () => {
    const fsStorage = createFsStorage();
    const capability = createFsStorageCapability(
      'p',
      new Set(['fs.storage.write']),
      createHost(fsStorage, createSecretStore()),
    );
    await capability?.write('a.txt', 'x');
    expect(fsStorage.write).toHaveBeenCalledWith('a.txt', 'x', undefined);
    expect(() => capability?.read('a.txt')).toThrow('未声明该能力');
  });

  it('密钥读写权限独立生效', async () => {
    const secret = createSecretStore();
    const reader = createSecretCapability(
      'p',
      new Set(['secret.read']),
      createHost(createFsStorage(), secret),
    );
    await expect(reader?.list()).resolves.toEqual(['token']);
    expect(() => reader?.set('token', 'x')).toThrow('未声明该能力');

    const writer = createSecretCapability(
      'p',
      new Set(['secret.write']),
      createHost(createFsStorage(), secret),
    );
    await writer?.set('token', 'x');
    expect(secret.set).toHaveBeenCalledWith('token', 'x');
    expect(() => writer?.get('token')).toThrow('未声明该能力');
  });
});
