// info MCP OAuth 存储 fail-closed 测试：safeStorage 不可用时拒绝明文落盘

// info mock 前缀变量（jest.mock 工厂允许引用）
let mockAvailable = true;
const mockEncrypt = jest.fn((plain: string) => Buffer.from(`enc:${plain}`));
const mockDecrypt = jest.fn((buffer: Buffer) =>
  buffer.toString('utf8').replace(/^enc:/, ''),
);
const mockStoreGet = jest.fn();
const mockStoreSet = jest.fn();
const mockStoreDelete = jest.fn();
const mockDisk = new Map<string, unknown>();

jest.mock('electron', () => ({
  __esModule: true,
  safeStorage: {
    isEncryptionAvailable: () => mockAvailable,
    encryptString: (plain: string) => mockEncrypt(plain),
    decryptString: (buffer: Buffer) => mockDecrypt(buffer),
  },
}));

jest.mock('../../../../nodeServer/store/basicsModel', () => ({
  __esModule: true,
  store: {
    get: (key: string) => mockStoreGet(key),
    set: (key: string, value: unknown) => mockStoreSet(key, value),
    delete: (key: string) => mockStoreDelete(key),
  },
}));

import { ElectronOAuthStorage } from '../storage';

beforeEach(() => {
  mockAvailable = true;
  mockEncrypt.mockClear();
  mockDecrypt.mockClear();
  mockDisk.clear();
  mockStoreGet.mockReset();
  mockStoreSet.mockReset();
  mockStoreDelete.mockReset();
  mockStoreGet.mockImplementation((key: string) => mockDisk.get(key));
  mockStoreSet.mockImplementation((key: string, value: unknown) => {
    mockDisk.set(key, value);
  });
  mockStoreDelete.mockImplementation((key: string) => {
    mockDisk.delete(key);
  });
});

describe('safeStorage 不可用', () => {
  it('token 仅写内存，不落盘明文', async () => {
    mockAvailable = false;
    const storage = new ElectronOAuthStorage('unavailable-1');
    await storage.saveTokens({ access_token: 'secret-access', token_type: 'Bearer' });
    expect(mockStoreSet).not.toHaveBeenCalled();
    await expect(storage.getTokens()).resolves.toMatchObject({
      access_token: 'secret-access',
    });
  });

  it('clientInfo 不落盘明文', async () => {
    mockAvailable = false;
    const storage = new ElectronOAuthStorage('unavailable-2');
    await storage.saveClientInformation({ client_id: 'client-1', client_secret: 'super-secret' });
    expect(mockStoreSet).not.toHaveBeenCalled();
    await expect(storage.getClientInformation()).resolves.toMatchObject({
      client_secret: 'super-secret',
    });
  });

  it('已持久化的加密凭据不读取（避免返回不可校验数据）', async () => {
    mockAvailable = false;
    mockStoreGet.mockReturnValue({
      lastUpdated: Date.now(),
      tokens: 'ZW5jOnsie30=',
    });
    const storage = new ElectronOAuthStorage('unavailable-3');
    await expect(storage.getTokens()).resolves.toBeUndefined();
  });
});

describe('safeStorage 可用', () => {
  it('token/clientInfo 加密后写入，磁盘不含明文 secret', async () => {
    const storage = new ElectronOAuthStorage('available-1');
    await storage.saveTokens({ access_token: 'secret-access', token_type: 'Bearer' });
    await storage.saveClientInformation({
      client_id: 'client-1',
      client_secret: 'super-secret',
    });
    expect(mockStoreSet).toHaveBeenCalled();
    const payload = mockStoreSet.mock.calls[mockStoreSet.mock.calls.length - 1][1] as Record<
      string,
      unknown
    >;
    expect(typeof payload.tokens).toBe('string');
    expect(typeof payload.clientInfo).toBe('string');
    expect(String(payload.clientInfo)).not.toContain('super-secret');
    expect(String(payload.tokens)).not.toContain('secret-access');
  });

  it('读取时解密还原 token 与 clientInfo', async () => {
    const storage = new ElectronOAuthStorage('available-2');
    await storage.saveTokens({ access_token: 'access-2', token_type: 'Bearer' });
    await storage.saveClientInformation({ client_id: 'c2', client_secret: 's2' });
    const persisted = mockStoreSet.mock.calls[mockStoreSet.mock.calls.length - 1][1] as Record<
      string,
      unknown
    >;
    mockStoreGet.mockReturnValue(persisted);
    await expect(storage.getTokens()).resolves.toMatchObject({ access_token: 'access-2' });
    await expect(storage.getClientInformation()).resolves.toMatchObject({
      client_secret: 's2',
    });
  });
});
