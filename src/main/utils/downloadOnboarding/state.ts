import { StoreStorageKey } from '../../consts';
import {
  isDownloadOnboardingSatisfied,
  normalizeDownloadOnboardingCompletion,
} from '../../../shared/download/onboarding';
import type { DownloadOnboardingCompletion } from '../../../shared/download/onboarding';

/** 主进程持久化读写接口 */
export interface DownloadOnboardingKeyValueStore {
  /** 读取键值 */
  get<T>(key: StoreStorageKey): T;
  /** 写入键值 */
  set<T>(key: StoreStorageKey, value: T): void;
}

/**
 * 读取已保存的引导完成记录
 * @param store 持久化存储
 * @returns 合法记录，缺失或非法时返回 null
 */
export const readDownloadOnboardingCompletion = (
  store: DownloadOnboardingKeyValueStore,
): DownloadOnboardingCompletion | null =>
  normalizeDownloadOnboardingCompletion(
    store.get<unknown>(StoreStorageKey.DownloadOnboardingStore),
  );

/**
 * 判断首次启动是否需要弹出独立引导窗口
 * @param store 持久化存储
 * @returns 是否需要引导
 */
export const shouldOpenDownloadOnboarding = (
  store: DownloadOnboardingKeyValueStore,
): boolean =>
  !isDownloadOnboardingSatisfied(
    store.get<unknown>(StoreStorageKey.DownloadOnboardingStore),
  );

/**
 * 写入引导完成记录
 * @param store 持久化存储
 * @param completion 引导记录
 * @returns 写入后的记录
 */
export const writeDownloadOnboardingCompletion = (
  store: DownloadOnboardingKeyValueStore,
  completion: DownloadOnboardingCompletion,
): DownloadOnboardingCompletion => {
  store.set(StoreStorageKey.DownloadOnboardingStore, completion);
  return completion;
};
