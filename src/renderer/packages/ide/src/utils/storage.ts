/** ide 独立页面 — 偏好存储封装（主进程持久化 + 内存缓存） */
import { readLocal, removeLocal, writeLocal } from '../../../agent-chat/src/utils/localStore';
import { StorageKey } from '../consts/storage';

/** 合法存储值类型 */
export type ValidValue = string | number | null | undefined | object;

/** 偏好存储操作封装（变更事件由 localStore 统一派发） */
export const Storage = {
  set<T = ValidValue>(key: StorageKey | string, value: T) {
    writeLocal(key, value);
  },

  get<T = ValidValue>(key: StorageKey | string, defaultValue?: T): T {
    return readLocal(key, defaultValue) as T;
  },

  remove(key: StorageKey | string) {
    removeLocal(key);
  },
};
