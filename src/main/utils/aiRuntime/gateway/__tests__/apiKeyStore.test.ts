/**
 * @jest-environment node
 */
// info 网关 API Key 存储测试：ensureGatewayApiKey 三分支（env 优先 / 持久化复用 / 自动生成）
// info 依赖 mock：electron safeStorage（加密往返一致）、basicsModel store、logger

// info mock electron safeStorage：isEncryptionAvailable=true，encrypt/decrypt 往返一致
jest.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: jest.fn(() => true),
    encryptString: jest.fn((raw: string) => Buffer.from(raw, 'utf8')),
    decryptString: jest.fn((buf: Buffer) => buf.toString('utf8')),
  },
}));

// info mock 持久化 store（避免加载 electron-store/knex 依赖链）
jest.mock('../../../nodeServer/store/basicsModel', () => ({
  store: {
    get: jest.fn(),
    set: jest.fn(),
    delete: jest.fn(),
  },
}));

// info mock logger（加密降级告警路径）
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { safeStorage } from 'electron';
import { store } from '../../../nodeServer/store/basicsModel';
import { StoreStorageKey } from '../../../../consts';
import { ensureGatewayApiKey } from '../apiKeyStore';

// info 自动生成 key 的持久化 store key（与 apiKeyStore 内部常量一致）
const AUTO_API_KEY_STORE_KEY = StoreStorageKey.GatewayAutoApiKeyStore;

// info 类型收窄：mock store 与 safeStorage 的方法签名
type MockStore = {
  get: jest.Mock<string | undefined, [string]>;
  set: jest.Mock<void, [string, unknown]>;
  delete: jest.Mock<void, [string]>;
};
type MockSafeStorage = {
  isEncryptionAvailable: jest.Mock<boolean, []>;
  encryptString: jest.Mock<Buffer, [string]>;
  decryptString: jest.Mock<string, [Buffer]>;
};

const mockStore = store as unknown as MockStore;
const mockSafeStorage = safeStorage as unknown as MockSafeStorage;

describe('ensureGatewayApiKey', () => {
  beforeEach(() => {
    delete process.env.GATEWAY_API_KEY;
    jest.clearAllMocks();
  });

  afterEach(() => {
    delete process.env.GATEWAY_API_KEY;
  });

  // info 分支 1：env 优先 —— 直接复用且不读/写 store
  it('env 已配置时直接复用且不读写 store', () => {
    process.env.GATEWAY_API_KEY = 'sk-env-priority';

    const result = ensureGatewayApiKey();

    expect(result).toBe('sk-env-priority');
    expect(process.env.GATEWAY_API_KEY).toBe('sk-env-priority');
    expect(mockStore.get).not.toHaveBeenCalled();
    expect(mockStore.set).not.toHaveBeenCalled();
  });

  // info 分支 2：持久化复用 —— 解密 store 中的 key 并写回 env
  it('env 为空且 store 已有持久化 key 时复用并写回 env', () => {
    const persistedRaw = 'sk-persisted-key';
    // info store 中保存的是 safeStorage 加密后的 base64 密文
    mockStore.get.mockReturnValue(
      Buffer.from(persistedRaw, 'utf8').toString('base64'),
    );

    const result = ensureGatewayApiKey();

    expect(result).toBe(persistedRaw);
    expect(process.env.GATEWAY_API_KEY).toBe(persistedRaw);
    expect(mockSafeStorage.decryptString).toHaveBeenCalled();
    expect(mockStore.set).not.toHaveBeenCalled();
  });

  // info 分支 3：自动生成 —— sk-yuna- 前缀、写入 store（加密落盘）、设置 env
  it('env 与 store 均空时自动生成 sk-yuna- 前缀 key、写入 store 并设置 env', () => {
    mockStore.get.mockReturnValue(undefined);

    const result = ensureGatewayApiKey();

    expect(result.startsWith('sk-yuna-')).toBe(true);
    // info uuid 去横线后为 32 位 hex，前缀 + 32 位 = 完整 key
    expect(result.length).toBe('sk-yuna-'.length + 32);
    expect(process.env.GATEWAY_API_KEY).toBe(result);

    // info 落库一次：store.set(key, 加密密文)
    expect(mockStore.set).toHaveBeenCalledTimes(1);
    const [savedKey, savedCipher] = mockStore.set.mock
      .calls[0] as [string, string];
    expect(savedKey).toBe(AUTO_API_KEY_STORE_KEY);
    expect(mockSafeStorage.encryptString).toHaveBeenCalledWith(result);
    // info 密文解密后等于返回值（保证下次启动可复用）
    expect(
      mockSafeStorage.decryptString(Buffer.from(savedCipher, 'base64')),
    ).toBe(result);
  });
});
