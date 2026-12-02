/**
 * petApiGuard — 对外 API 的占用锁校验（需锁动作共用）。
 *
 * 锁记录由 petApiLock 维护；本模块只做「是否持锁 / 锁是否仍归调用方」判定，
 * 失败结果直接可作接口响应体返回（无需各 handler 重复拼装）。
 */
import { getPetLock } from './petApiLock';

/** 锁校验失败响应 */
export interface PetApiLockFailure {
  /** 恒为 false */
  ok: false;
  /** 失败原因（无锁标记 / 锁失效） */
  error: 'lock-required' | 'lock-lost';
  /** 锁失效细分（missing=从未持锁，owned-by-other=他人持有） */
  cause?: 'missing' | 'owned-by-other';
}

/**
 * 校验调用方是否仍持有该实例占用锁
 * @param petId 实例 id
 * @param lockId 调用方声明的锁 id
 * @returns 通过返回 null；否则返回可直接响应的失败体
 */
export const checkPetApiLock = (
  petId: string,
  lockId: string,
): PetApiLockFailure | null => {
  if (!lockId) {
    return { ok: false, error: 'lock-required' };
  }
  /** 当前有效锁（过期记录已被惰性清理） */
  const current = getPetLock(petId);
  if (!current) {
    return { ok: false, error: 'lock-lost', cause: 'missing' };
  }
  if (current.lockId !== lockId) {
    return { ok: false, error: 'lock-lost', cause: 'owned-by-other' };
  }
  return null;
};

/** 收窄非空字符串（各 handler 共用） */
export const asText = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

/** 收窄有限数值（非有限值回退缺省） */
export const asNumber = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
