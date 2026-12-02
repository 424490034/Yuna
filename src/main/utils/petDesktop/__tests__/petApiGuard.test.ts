/**
 * petApiGuard — 对外 API 锁校验单测。
 *
 * 覆盖：无 lockId / 从未持锁 / 他人持有 / 正确持有四类分支，
 * 以及 asText / asNumber 的收窄行为。
 *
 * @jest-environment node
 */
import { acquirePetLock, resetPetLocks } from '../petApiLock';
import { asNumber, asText, checkPetApiLock } from '../petApiGuard';

/** 演示用实例 id */
const PET = 'main';

beforeEach(() => {
  resetPetLocks();
  jest.useFakeTimers();
  jest.setSystemTime(1_000_000);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('checkPetApiLock', () => {
  it('未带 lockId 时返回 lock-required', () => {
    expect(checkPetApiLock(PET, '')).toEqual({ ok: false, error: 'lock-required' });
  });

  it('从未持锁时返回 lock-lost（cause=missing）', () => {
    expect(checkPetApiLock(PET, 'ghost')).toEqual({
      ok: false,
      error: 'lock-lost',
      cause: 'missing',
    });
  });

  it('他人持有时返回 lock-lost（cause=owned-by-other）', () => {
    const acquired = acquirePetLock({ petId: PET });
    if (!acquired.ok) {
      throw new Error('期望取锁成功');
    }
    expect(checkPetApiLock(PET, 'other-lock')).toEqual({
      ok: false,
      error: 'lock-lost',
      cause: 'owned-by-other',
    });
  });

  it('正确持有锁时校验通过', () => {
    const acquired = acquirePetLock({ petId: PET });
    if (!acquired.ok) {
      throw new Error('期望取锁成功');
    }
    expect(checkPetApiLock(PET, acquired.lockId)).toBeNull();
  });

  it('锁过期后校验失败（cause=missing）', () => {
    const acquired = acquirePetLock({ petId: PET, ttlMs: 1_000 });
    if (!acquired.ok) {
      throw new Error('期望取锁成功');
    }
    jest.setSystemTime(1_002_000);
    expect(checkPetApiLock(PET, acquired.lockId)).toEqual({
      ok: false,
      error: 'lock-lost',
      cause: 'missing',
    });
  });
});

describe('入参收窄', () => {
  it('asText 仅保留非空字符串', () => {
    expect(asText('  abc ')).toBe('abc');
    expect(asText(123)).toBe('');
    expect(asText(null)).toBe('');
    expect(asText('   ')).toBe('');
  });

  it('asNumber 丢弃非有限值', () => {
    expect(asNumber(1.5, 0)).toBe(1.5);
    expect(asNumber(Number.NaN, 9)).toBe(9);
    expect(asNumber('3', 9)).toBe(9);
    expect(asNumber(Infinity, 9)).toBe(9);
  });
});
