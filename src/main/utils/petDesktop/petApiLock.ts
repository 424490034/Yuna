/**
 * petApiLock — 桌宠占用锁（进程内，按实例独占）。
 *
 * 外部驱动（第三方接口）取锁期间独占该实例：自动事件让路、宠物静止、禁止睡下；
 * 锁按到期时间惰性失效，不依赖常驻定时器。
 */

/** 新建 / 续期入参 */
export interface PetLockAcquireInput {
  /** 实例 id */
  petId: string;
  /** 续期用的锁 id（缺省=新建） */
  lockId?: string;
  /** 有效期（毫秒；缺省 60 秒） */
  ttlMs?: number;
}

/** 锁记录 */
export interface PetLockRecord {
  /** 锁 id */
  lockId: string;
  /** 到期时间戳（毫秒） */
  expiresAt: number;
}

/** 取锁成功 */
export interface PetLockAcquireOk {
  /** 成功标记 */
  ok: true;
  /** 锁 id */
  lockId: string;
  /** 到期时间戳 */
  expiresAt: number;
}

/** 取锁失败 */
export interface PetLockAcquireFail {
  /** 失败标记 */
  ok: false;
  /** 失败原因 */
  error: 'lock-required' | 'lock-lost' | 'invalid-pet-id';
  /** 锁失效的具体原因（仅 lock-lost） */
  cause?: 'expired' | 'missing' | 'owned-by-other';
}

/** 取锁结果 */
export type PetLockAcquireResult = PetLockAcquireOk | PetLockAcquireFail;

/** 释放入参 */
export interface PetLockReleaseInput {
  /** 实例 id */
  petId: string;
  /** 锁 id */
  lockId: string;
}

/** 释放结果 */
export interface PetLockReleaseResult {
  /** 处理成功（幂等，不代表真的释放了） */
  ok: boolean;
  /** 本次是否真的释放了锁（仅 ok=true 时携带） */
  released?: boolean;
  /** 失败原因（仅 petId 非法） */
  error?: 'invalid-pet-id';
}

/** 默认锁有效期（毫秒） */
const DEFAULT_LOCK_TTL_MS = 60 * 1000;

/** 实例 id 合法形状（与设置存储口径一致：字母数字下划线连字符，1-64 位） */
const PET_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

/** 实例 id → 锁记录 */
const locks = new Map<string, PetLockRecord>();

/** 生成锁 id（时间戳 + 随机段，进程内唯一足够） */
const createLockId = (): string =>
  `petlock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** 归一实例 id（空白或形状非法返回空串，防任意键撑爆锁表） */
const normalizePetId = (petId: unknown): string => {
  if (typeof petId !== 'string') {
    return '';
  }
  /** 去空白后的实例 id */
  const trimmed = petId.trim();
  return PET_ID_PATTERN.test(trimmed) ? trimmed : '';
};

/** 读取有效锁（过期即惰性删除并返回 null） */
const readValidLock = (petId: string, now: number): PetLockRecord | null => {
  const record = locks.get(petId);
  if (!record) {
    return null;
  }
  if (record.expiresAt <= now) {
    locks.delete(petId);
    return null;
  }
  return record;
};

/**
 * 取锁或续期
 * @param input 实例 id、可选锁 id 与有效期
 * @returns 成功返回锁 id 与到期时间；失败返回原因
 */
export function acquirePetLock(input: PetLockAcquireInput): PetLockAcquireResult {
  /** 归一实例 id */
  const petId = normalizePetId(input.petId);
  if (!petId) {
    return { ok: false, error: 'invalid-pet-id' };
  }
  /** 当前时间 */
  const now = Date.now();
  /** 原始记录（区分「本实例曾持锁但已过期」与「从未持锁」） */
  const rawRecord = locks.get(petId);
  /** 有效锁（过期即惰性删除） */
  const current = readValidLock(petId, now);
  /** 请求的续期锁 id */
  const requestedLockId = typeof input.lockId === 'string' ? input.lockId.trim() : '';
  /** 有效期（非法值回落默认） */
  const ttlMs =
    typeof input.ttlMs === 'number' && Number.isFinite(input.ttlMs) && input.ttlMs > 0
      ? Math.trunc(input.ttlMs)
      : DEFAULT_LOCK_TTL_MS;

  if (requestedLockId) {
    // info 续期：本实例曾持同 id 锁但已过期 → expired；从未持锁 → missing；归属他人 → owned-by-other
    if (!current) {
      return {
        ok: false,
        error: 'lock-lost',
        cause: rawRecord && rawRecord.lockId === requestedLockId ? 'expired' : 'missing',
      };
    }
    if (current.lockId !== requestedLockId) {
      return { ok: false, error: 'lock-lost', cause: 'owned-by-other' };
    }
    current.expiresAt = now + ttlMs;
    return { ok: true, lockId: current.lockId, expiresAt: current.expiresAt };
  }

  // info 新建：已被他人持有则拒绝
  if (current) {
    return { ok: false, error: 'lock-required' };
  }
  /** 新锁记录 */
  const created: PetLockRecord = {
    lockId: createLockId(),
    expiresAt: now + ttlMs,
  };
  locks.set(petId, created);
  return { ok: true, lockId: created.lockId, expiresAt: created.expiresAt };
}

/**
 * 释放锁（幂等）
 * @param input 实例 id 与锁 id
 * @returns released 表示本次是否真的移除了锁
 */
export function releasePetLock(input: PetLockReleaseInput): PetLockReleaseResult {
  /** 归一实例 id */
  const petId = normalizePetId(input.petId);
  if (!petId) {
    return { ok: false, error: 'invalid-pet-id' };
  }
  /** 有效锁 */
  const current = readValidLock(petId, Date.now());
  /** 请求的锁 id */
  const lockId = typeof input.lockId === 'string' ? input.lockId.trim() : '';
  // info 无锁、锁已过期、锁 id 不匹配：都不真正释放，但仍按幂等成功返回
  if (!current || !lockId || current.lockId !== lockId) {
    return { ok: true, released: false };
  }
  locks.delete(petId);
  return { ok: true, released: true };
}

/** 读取实例当前有效锁（无锁或已过期返回 null） */
export function getPetLock(petId: string): PetLockRecord | null {
  /** 归一实例 id */
  const key = normalizePetId(petId);
  if (!key) {
    return null;
  }
  return readValidLock(key, Date.now());
}

/** 实例是否处于占用中 */
export function isPetLocked(petId: string): boolean {
  return getPetLock(petId) !== null;
}

/** 自动事件（余额/碎碎念/工作状态）在锁占用期是否应让路 */
export function shouldSilenceAutoEvent(petId: string): boolean {
  return isPetLocked(petId);
}

/** 清空全部锁（单测隔离用） */
export function resetPetLocks(): void {
  locks.clear();
}
