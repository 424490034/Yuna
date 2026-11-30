/**
 * usePetApiLockState — 订阅主进程占用锁状态（锁占用期间自动事件让路）。
 *
 * 主进程取锁/释放时经 pet-api:lock 推送 { petId, locked, expiresAt }；
 * 本 hook 维护「当前被占用实例集合」，余额播报与周期碎碎念据此让路。
 * 锁到期由时间戳惰性判定，避免依赖主进程再推一次释放。
 */
import { useCallback, useEffect, useRef } from 'react';

/** 主进程锁状态通道（与主进程常量同值） */
export const PET_LOCK_STATE_CHANNEL = 'pet-api:lock';

/** 锁状态推送负载 */
export interface PetLockStatePayload {
  /** 实例 id */
  petId: string;
  /** 是否占用中 */
  locked: boolean;
  /** 到期时间戳（占用时携带） */
  expiresAt?: number;
}

/** hook 返回值 */
export interface PetApiLockStateController {
  /** 指定实例当前是否被第三方占用（到期即视为释放） */
  isLocked: (petId: string) => boolean;
}

/** 订阅占用锁状态（返回同步查询函数，供事件回调内直接读） */
export const usePetApiLockState = (): PetApiLockStateController => {
  /** petId → 到期时间戳（Infinity 表示无期限记录） */
  const locksRef = useRef<Map<string, number>>(new Map());

  /** 挂载订阅锁状态推送 */
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer?.on<PetLockStatePayload>(
      PET_LOCK_STATE_CHANNEL,
      (payload) => {
        if (!payload || typeof payload.petId !== 'string') {
          return;
        }
        if (payload.locked) {
          // info 无到期时间按无期限记录（Infinity），避免立即被惰性判定为已过期
          locksRef.current.set(payload.petId, payload.expiresAt ?? Number.POSITIVE_INFINITY);
        } else {
          locksRef.current.delete(payload.petId);
        }
      },
    );
    return () => {
      unsubscribe?.();
    };
  }, []);

  /** 查询实例是否被占用（到期惰性清除） */
  const isLocked = useCallback((petId: string): boolean => {
    /** 到期时间戳 */
    const expiresAt = locksRef.current.get(petId);
    if (expiresAt === undefined) {
      return false;
    }
    if (expiresAt <= Date.now()) {
      locksRef.current.delete(petId);
      return false;
    }
    return true;
  }, []);

  return { isLocked };
};
