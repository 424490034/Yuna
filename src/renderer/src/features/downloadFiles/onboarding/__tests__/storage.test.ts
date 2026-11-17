import {
  ONBOARDING_STORAGE_KEY,
  OnboardingStorageError,
  isOnboardingSatisfied,
  parseOnboardingRecord,
  readOnboardingRecord,
  saveOnboardingRecord,
} from '../storage';
import { DISCLAIMER_VERSION } from '../types';
import type { OnboardingRecord } from '../types';

/** 合法引导记录样例 */
const RECORD: OnboardingRecord = {
  version: DISCLAIMER_VERSION,
  acceptedAt: '2026-01-01T00:00:00.000Z',
  locale: 'zh-CN',
};

describe('download onboarding storage', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    window.localStorage.clear();
  });

  it('保存后可回读完整记录', () => {
    saveOnboardingRecord(RECORD);
    expect(readOnboardingRecord()).toEqual(RECORD);
  });

  it('拒绝非法或缺失记录', () => {
    expect(parseOnboardingRecord(null)).toBeNull();
    expect(parseOnboardingRecord('{')).toBeNull();
    expect(parseOnboardingRecord('{"version":"1"}')).toBeNull();
    expect(
      parseOnboardingRecord(
        JSON.stringify({ ...RECORD, locale: 'unsupported' }),
      ),
    ).toBeNull();
  });

  it('仅当前版本视为已确认', () => {
    expect(isOnboardingSatisfied(RECORD)).toBe(true);
    expect(
      isOnboardingSatisfied({ ...RECORD, version: DISCLAIMER_VERSION - 1 }),
    ).toBe(false);
  });

  it('写入失败时抛出持久化错误', () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => saveOnboardingRecord(RECORD)).toThrow(OnboardingStorageError);
  });

  it('写入未生效时抛出校验错误', () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      // 静默丢弃写入，模拟存储不可用
    });
    expect(() => saveOnboardingRecord(RECORD)).toThrow(
      new OnboardingStorageError('verify-failed'),
    );
  });

  it('使用固定存储键', () => {
    saveOnboardingRecord(RECORD);
    expect(window.localStorage.getItem(ONBOARDING_STORAGE_KEY)).toContain(
      'acceptedAt',
    );
  });
});
