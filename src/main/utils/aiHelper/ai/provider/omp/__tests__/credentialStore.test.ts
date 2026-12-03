/**
 * OMP OAuth 凭据存储测试：safeStorage 加密落盘、不可用拒绝保存、移除清理。
 *
 * @jest-environment node
 */
jest.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: jest.fn(() => true),
    encryptString: jest.fn((value: string) => Buffer.from(`enc:${value}`, 'utf8')),
    decryptString: jest.fn((buffer: Buffer) =>
      buffer.toString('utf8').replace(/^enc:/, ''),
    ),
  },
}));

// info 内存存储替身，避免加载 electron-store/knex 依赖链
jest.mock('../../../../../nodeServer/store/basicsModel', () => {
  const data = new Map<string, unknown>();
  return {
    store: {
      get: (key: string) => data.get(key),
      set: (key: string, value: unknown) => {
        data.set(key, value);
      },
      delete: (key: string) => {
        data.delete(key);
      },
      has: (key: string) => data.has(key),
    },
  };
});

import { safeStorage } from 'electron';
import { StoreStorageKey } from '../../../../../../consts';
import { store } from '../../../../../nodeServer/store/basicsModel';
import { ompOAuthCredentialStore } from '../credentialStore';

// info 读取落盘原始编码表
function readRaw(): Record<string, string> {
  return store.get<Record<string, string>>(StoreStorageKey.OmpOAuthCredentialsStore) ?? {};
}

describe('ompOAuthCredentialStore', () => {
  beforeEach(() => {
    jest.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(true);
  });

  afterEach(() => {
    ompOAuthCredentialStore.remove('devin-store-test');
    ompOAuthCredentialStore.remove('devin-unavailable-test');
    ompOAuthCredentialStore.remove('devin-remove-test');
  });

  it('加密保存并可完整读回', () => {
    const saved = ompOAuthCredentialStore.save('devin-store-test', {
      accessToken: 'secret-token',
      expiresAt: 123,
    });
    expect(saved).toEqual({ ok: true });
    expect(ompOAuthCredentialStore.load('devin-store-test')).toEqual({
      accessToken: 'secret-token',
      expiresAt: 123,
    });
  });

  it('落盘值不包含明文令牌', () => {
    ompOAuthCredentialStore.save('devin-store-test', { accessToken: 'secret-token' });
    const raw = readRaw()['devin-store-test'];
    expect(raw.startsWith('safe:')).toBe(true);
    expect(raw).not.toContain('secret-token');
  });

  it('safeStorage 不可用时拒绝保存且不落盘', () => {
    jest.mocked(safeStorage.isEncryptionAvailable).mockReturnValue(false);
    const saved = ompOAuthCredentialStore.save('devin-unavailable-test', {
      accessToken: 'secret-token',
    });
    expect(saved).toEqual({ ok: false, error: 'safe-storage-unavailable' });
    expect(ompOAuthCredentialStore.load('devin-unavailable-test')).toBeUndefined();
    expect(readRaw()['devin-unavailable-test']).toBeUndefined();
  });

  it('移除后不再可读', () => {
    ompOAuthCredentialStore.save('devin-remove-test', { accessToken: 'secret-token' });
    ompOAuthCredentialStore.remove('devin-remove-test');
    expect(ompOAuthCredentialStore.load('devin-remove-test')).toBeUndefined();
    expect(readRaw()['devin-remove-test']).toBeUndefined();
  });
});
