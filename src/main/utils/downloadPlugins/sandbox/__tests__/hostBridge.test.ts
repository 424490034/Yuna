import type { DownloadPluginCapabilityName } from '../../types';
import type { PluginFsStorage } from '../../fsStorage/fsStorage';
import type { PluginSecretStore } from '../../secretStore/secretStore';
import { createSandboxHostCall } from '../hostBridge';
import type { SandboxHostDependencies } from '../hostBridge';

/** 创建文件存储与密钥存储替身 */
const createStorageDependencies = (): {
  fsStorage: PluginFsStorage;
  secret: PluginSecretStore;
} => ({
  fsStorage: {
    exists: jest.fn(async () => true),
    stat: jest.fn(async () => ({
      size: 2,
      isFile: true,
      isDirectory: false,
      mtimeMs: 1,
    })),
    read: jest.fn(async () => 'ok'),
    write: jest.fn(async () => undefined),
    delete: jest.fn(async () => true),
    rename: jest.fn(async () => undefined),
    mkdir: jest.fn(async () => undefined),
    list: jest.fn(async () => []),
    usage: jest.fn(async () => ({ bytes: 2, files: 1, quotaBytes: 10 })),
  },
  secret: {
    available: () => true,
    get: jest.fn(async () => 'secret-value'),
    set: jest.fn(async () => undefined),
    delete: jest.fn(async () => true),
    list: jest.fn(async () => ['token']),
  },
});

/** 创建宿主依赖 */
const createDependencies = (
  overrides: Partial<SandboxHostDependencies> = {},
): SandboxHostDependencies => {
  const storage: Record<string, string> = {};
  const metadata: Record<string, string> = {};
  return {
    appendLog: jest.fn(),
    getConfig: () => ({ mode: 'fast' }),
    getStorage: () => ({ ...storage }),
    setStorageItem: (key, value) => {
      storage[key] = value;
    },
    deleteStorageItem: (key) => {
      delete storage[key];
    },
    getMetadata: () => ({ ...metadata }),
    setMetadataItem: (key, value) => {
      metadata[key] = value;
    },
    deleteMetadataItem: (key) => {
      delete metadata[key];
    },
    notify: jest.fn(),
    appInfo: {
      name: 'Yuna',
      version: '1.0.0',
      platform: 'win32',
      locale: 'zh-CN',
    },
    translate: (key) => key,
    http: jest.fn(async () => ({
      status: 200,
      headers: {},
      body: 'ok',
      truncated: false,
    })),
    ...overrides,
  };
};

/** 创建宿主调用 */
const createCall = (
  permissions: DownloadPluginCapabilityName[],
  dependencies: SandboxHostDependencies,
  writableMetadata = true,
) =>
  createSandboxHostCall({
    pluginId: 'example.sandbox',
    permissions: new Set(permissions),
    writableMetadata,
    dependencies,
  });

describe('sandbox host bridge', () => {
  it('未声明能力时拒绝调用', async () => {
    const call = createCall([], createDependencies());
    await expect(call('storage.get', '{"key":"a"}')).rejects.toThrow(
      '未声明该能力',
    );
    await expect(call('http', '{"url":"https://example.com"}')).rejects.toThrow(
      '未声明该能力',
    );
  });

  it('按权限读写存储与元数据', async () => {
    const dependencies = createDependencies();
    const call = createCall(['storage', 'metadata'], dependencies);
    await call('storage.set', '{"key":"token","value":"abc"}');
    expect(await call('storage.get', '{"key":"token"}')).toBe('"abc"');
    await call('metadata.set', '{"key":"step","value":"1"}');
    expect(await call('metadata.has', '{"key":"step"}')).toBe('true');
  });

  it('终止态钩子拒绝写入元数据', async () => {
    const call = createCall(['metadata'], createDependencies(), false);
    await expect(
      call('metadata.set', '{"key":"step","value":"1"}'),
    ).rejects.toThrow('不允许写入元数据');
  });

  it('拒绝危险 HTTP 地址与非法请求体', async () => {
    const call = createCall(['http'], createDependencies());
    await expect(call('http', '{"url":"file:///etc/passwd"}')).rejects.toThrow(
      'http/https',
    );
    await expect(
      call('http', '{"url":"https://example.com","body":"x"}'),
    ).rejects.toThrow('POST');
  });

  it('记录日志并投递通知', async () => {
    const dependencies = createDependencies();
    const call = createCall(['log', 'notify'], dependencies);
    await call('log', '{"level":"warn","message":"hello"}');
    expect(dependencies.appendLog).toHaveBeenCalledWith('warn', 'hello');
    await call(
      'notify',
      '{"event":{"title":"完成","body":"文件已下载","level":"info"}}',
    );
    expect(dependencies.notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: '完成', body: '文件已下载' }),
    );
  });

  it('未声明文件与密钥权限时拒绝调用', async () => {
    const call = createCall(
      [],
      createDependencies(createStorageDependencies()),
    );
    await expect(
      call('fsStorage.read', '{"path":"a.txt"}'),
    ).rejects.toThrow('未声明该能力');
    await expect(
      call('fsStorage.write', '{"path":"a.txt","data":"x"}'),
    ).rejects.toThrow('未声明该能力');
    await expect(call('secret.get', '{"key":"token"}')).rejects.toThrow(
      '未声明该能力',
    );
  });

  it('按读写权限拆分文件存储能力', async () => {
    const storageDependencies = createStorageDependencies();
    const readOnly = createCall(
      ['fs.storage.read'],
      createDependencies(storageDependencies),
    );
    await expect(
      readOnly('fsStorage.read', '{"path":"a.txt"}'),
    ).resolves.toBe('"ok"');
    await expect(
      readOnly('fsStorage.write', '{"path":"a.txt","data":"x"}'),
    ).rejects.toThrow('未声明该能力');

    const writeOnly = createCall(
      ['fs.storage.write'],
      createDependencies(storageDependencies),
    );
    await writeOnly(
      'fsStorage.write',
      '{"path":"a.txt","data":"x","overwrite":false}',
    );
    expect(storageDependencies.fsStorage.write).toHaveBeenCalledWith(
      'a.txt',
      'x',
      { overwrite: false, encoding: undefined },
    );
    await expect(
      writeOnly('fsStorage.read', '{"path":"a.txt"}'),
    ).rejects.toThrow('未声明该能力');
  });

  it('按读写权限拆分密钥存储能力', async () => {
    const storageDependencies = createStorageDependencies();
    const readOnly = createCall(
      ['secret.read'],
      createDependencies(storageDependencies),
    );
    await expect(readOnly('secret.list', '{}')).resolves.toBe('["token"]');
    await expect(
      readOnly('secret.set', '{"key":"token","value":"x"}'),
    ).rejects.toThrow('未声明该能力');

    const writeOnly = createCall(
      ['secret.write'],
      createDependencies(storageDependencies),
    );
    await writeOnly('secret.set', '{"key":"token","value":"x"}');
    expect(storageDependencies.secret.set).toHaveBeenCalledWith('token', 'x');
    await expect(writeOnly('secret.get', '{"key":"token"}')).rejects.toThrow(
      '未声明该能力',
    );
  });
});
