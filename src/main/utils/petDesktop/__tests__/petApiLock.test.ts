/**
 * petApiLock — 占用锁单测（新建 / 续期 / 失效 / 抢占 / 幂等释放 / 过期清理）。
 *
 * @jest-environment node
 */
import {
  acquirePetLock,
  getPetLock,
  isPetLocked,
  releasePetLock,
  resetPetLocks,
  shouldSilenceAutoEvent,
} from '../petApiLock';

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

describe('petApiLock 占用锁', () => {
  it('不传 lockId 时新建锁并返回 lockId 与到期时间', () => {
    const result = acquirePetLock({ petId: PET, ttlMs: 5_000 });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error('期望新建成功');
    }
    expect(result.lockId).toBeTruthy();
    expect(result.expiresAt).toBe(1_005_000);
    expect(isPetLocked(PET)).toBe(true);
    expect(getPetLock(PET)?.lockId).toBe(result.lockId);
  });

  it('锁已被他人持有时再无 lockId 新建被拒绝', () => {
    const first = acquirePetLock({ petId: PET });
    expect(first.ok).toBe(true);
    const second = acquirePetLock({ petId: PET });
    expect(second).toEqual({ ok: false, error: 'lock-required' });
  });

  it('携带相同 lockId 时续期并刷新到期时间', () => {
    const first = acquirePetLock({ petId: PET, ttlMs: 1_000 });
    if (!first.ok) {
      throw new Error('期望新建成功');
    }
    jest.setSystemTime(1_000_400);
    const renewed = acquirePetLock({ petId: PET, lockId: first.lockId, ttlMs: 2_000 });
    expect(renewed.ok).toBe(true);
    if (!renewed.ok) {
      throw new Error('期望续期成功');
    }
    expect(renewed.lockId).toBe(first.lockId);
    expect(renewed.expiresAt).toBe(1_002_400);
  });

  it('携带他人 lockId 时返回 lock-lost 且原因归属他人', () => {
    const first = acquirePetLock({ petId: PET });
    if (!first.ok) {
      throw new Error('期望新建成功');
    }
    const stolen = acquirePetLock({ petId: PET, lockId: 'other-lock' });
    expect(stolen).toEqual({ ok: false, error: 'lock-lost', cause: 'owned-by-other' });
    expect(getPetLock(PET)?.lockId).toBe(first.lockId);
  });

  it('原 lockId 在过期后续期返回 lock-lost（原因已失效）', () => {
    const first = acquirePetLock({ petId: PET, ttlMs: 1_000 });
    if (!first.ok) {
      throw new Error('期望新建成功');
    }
    jest.setSystemTime(1_001_001);
    const renewed = acquirePetLock({ petId: PET, lockId: first.lockId });
    expect(renewed).toEqual({ ok: false, error: 'lock-lost', cause: 'expired' });
    expect(isPetLocked(PET)).toBe(false);
  });

  it('锁过期后他人可不带 lockId 抢占新建', () => {
    const first = acquirePetLock({ petId: PET, ttlMs: 1_000 });
    expect(first.ok).toBe(true);
    jest.setSystemTime(1_001_001);
    const next = acquirePetLock({ petId: PET, ttlMs: 1_000 });
    expect(next.ok).toBe(true);
    if (!next.ok || !first.ok) {
      throw new Error('期望抢占成功');
    }
    expect(next.lockId).not.toBe(first.lockId);
  });

  it('无锁时携带 lockId 续期返回 lock-lost（原因缺失）', () => {
    expect(acquirePetLock({ petId: PET, lockId: 'ghost' })).toEqual({
      ok: false,
      error: 'lock-lost',
      cause: 'missing',
    });
  });

  it('释放幂等：重复释放与错误 lockId 均不报错', () => {
    const first = acquirePetLock({ petId: PET });
    if (!first.ok) {
      throw new Error('期望新建成功');
    }
    expect(releasePetLock({ petId: PET, lockId: 'other-lock' })).toEqual({
      ok: true,
      released: false,
    });
    expect(isPetLocked(PET)).toBe(true);
    expect(releasePetLock({ petId: PET, lockId: first.lockId })).toEqual({
      ok: true,
      released: true,
    });
    expect(releasePetLock({ petId: PET, lockId: first.lockId })).toEqual({
      ok: true,
      released: false,
    });
    expect(isPetLocked(PET)).toBe(false);
  });

  it('过期锁被惰性清理（读取即失效，不依赖定时器）', () => {
    acquirePetLock({ petId: PET, ttlMs: 1_000 });
    jest.setSystemTime(1_002_000);
    expect(isPetLocked(PET)).toBe(false);
    expect(getPetLock(PET)).toBeNull();
  });

  it('shouldSilenceAutoEvent 在锁占用期为真，释放后为假', () => {
    expect(shouldSilenceAutoEvent(PET)).toBe(false);
    const first = acquirePetLock({ petId: PET });
    if (!first.ok) {
      throw new Error('期望新建成功');
    }
    expect(shouldSilenceAutoEvent(PET)).toBe(true);
    releasePetLock({ petId: PET, lockId: first.lockId });
    expect(shouldSilenceAutoEvent(PET)).toBe(false);
  });

  it('实例 id 非法时拒绝新建与释放', () => {
    expect(acquirePetLock({ petId: '  ' })).toEqual({ ok: false, error: 'invalid-pet-id' });
    expect(releasePetLock({ petId: '', lockId: 'x' })).toEqual({
      ok: false,
      error: 'invalid-pet-id',
    });
  });

  it('实例 id 形状非法（超长/特殊字符）时拒绝，防锁表无界增长', () => {
    /** 超过 64 位的合法字符 id */
    const tooLong = 'a'.repeat(65);
    /** 含非法字符的 id */
    const weird = 'bad/id with space';
    expect(acquirePetLock({ petId: tooLong })).toEqual({ ok: false, error: 'invalid-pet-id' });
    expect(acquirePetLock({ petId: weird })).toEqual({ ok: false, error: 'invalid-pet-id' });
    expect(releasePetLock({ petId: weird, lockId: 'x' })).toEqual({
      ok: false,
      error: 'invalid-pet-id',
    });
    expect(getPetLock(weird)).toBeNull();
  });
});
