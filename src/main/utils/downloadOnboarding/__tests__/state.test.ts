import { StoreStorageKey } from '../../../consts';
import {
  readDownloadOnboardingCompletion,
  shouldOpenDownloadOnboarding,
  writeDownloadOnboardingCompletion,
} from '../state';
import type { DownloadOnboardingKeyValueStore } from '../state';
import { DOWNLOAD_ONBOARDING_DISCLAIMER_VERSION } from '../../../../shared/download/onboarding';

/**
 * 创建内存存储
 * @returns 测试存储
 */
const createStore = (): DownloadOnboardingKeyValueStore => {
  const data = new Map<StoreStorageKey, unknown>();
  return {
    get: <T>(key: StoreStorageKey): T => data.get(key) as T,
    set: <T>(key: StoreStorageKey, value: T): void => {
      data.set(key, value);
    },
  };
};

/** 合法记录 */
const RECORD = {
  version: DOWNLOAD_ONBOARDING_DISCLAIMER_VERSION,
  acceptedAt: '2026-01-01T00:00:00.000Z',
  locale: 'zh-CN' as const,
};

describe('download onboarding main state', () => {
  it('首次启动需要弹出独立引导窗口', () => {
    expect(shouldOpenDownloadOnboarding(createStore())).toBe(true);
  });

  it('调试会话不弹引导窗口，保证主窗口与 nodeServer 可直接就绪', () => {
    const store = createStore();
    expect(shouldOpenDownloadOnboarding(store, { debug: true })).toBe(false);
    writeDownloadOnboardingCompletion(store, RECORD);
    expect(shouldOpenDownloadOnboarding(store, { debug: true })).toBe(false);
  });

  it('完成引导后重复启动不再弹出', () => {
    const store = createStore();
    writeDownloadOnboardingCompletion(store, RECORD);
    expect(shouldOpenDownloadOnboarding(store)).toBe(false);
    expect(readDownloadOnboardingCompletion(store)).toEqual(RECORD);
  });

  it('记录损坏或版本过期时重新引导', () => {
    const store = createStore();
    store.set(StoreStorageKey.DownloadOnboardingStore, { version: '1' });
    expect(shouldOpenDownloadOnboarding(store)).toBe(true);

    store.set(StoreStorageKey.DownloadOnboardingStore, {
      ...RECORD,
      version: DOWNLOAD_ONBOARDING_DISCLAIMER_VERSION - 1,
    });
    expect(shouldOpenDownloadOnboarding(store)).toBe(true);
  });

  it('缺失翻译语言不会被视为合法记录', () => {
    const store = createStore();
    store.set(StoreStorageKey.DownloadOnboardingStore, {
      ...RECORD,
      locale: 'unknown',
    });
    expect(readDownloadOnboardingCompletion(store)).toBeNull();
    expect(shouldOpenDownloadOnboarding(store)).toBe(true);
  });
});
