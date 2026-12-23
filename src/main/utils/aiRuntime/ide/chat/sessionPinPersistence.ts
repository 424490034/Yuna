/**
 * sessionPinPersistence — 会话置顶标识的读写适配层。
 * 脏数据按空列表兜底，写入失败静默，置顶丢失不影响会话可用性。
 */
import { StoreStorageKey } from '../../../../consts';
import {
  applySessionPin,
  normalizePinnedSessionIds,
} from './sessionPinCore';
import {
  IDE_SESSION_PINS_GLOBAL_KEY,
  getIdeSessionPinStore,
} from './sessionPinStore';

/** 存储适配器形状（测试可注入内存实现） */
export interface SessionPinStorageLike {
  /** 读取键值 */
  get(key: string): unknown;
  /** 写入键值 */
  set(key: string, value: unknown): void;
}

/** 置顶持久化接口 */
export interface SessionPinPersistence {
  /** 读取全部置顶会话 id */
  load(): string[];
  /** 设置单个会话置顶状态，返回写入后的状态 */
  setPinned(sessionId: string, pinned: boolean): boolean;
  /** 切换单个会话置顶状态，返回切换后的状态 */
  toggle(sessionId: string): boolean;
  /** 判断会话是否置顶 */
  isPinned(sessionId: string): boolean;
}

/** 读取置顶列表（脏数据兜底空列表） */
function readPins(storage: SessionPinStorageLike): string[] {
  try {
    return normalizePinnedSessionIds(storage.get(StoreStorageKey.IdeYunaSessionPins));
  } catch {
    return [];
  }
}

/** 写入置顶列表（写失败静默） */
function writePins(storage: SessionPinStorageLike, ids: string[]): void {
  try {
    storage.set(StoreStorageKey.IdeYunaSessionPins, ids);
  } catch {
    /* 置顶写入失败静默：列表展示降级，不影响会话读写 */
  }
}

/** 创建置顶持久化实例（默认使用进程级存储单例） */
export function createSessionPinPersistence(
  storage: SessionPinStorageLike = getIdeSessionPinStore(),
): SessionPinPersistence {
  return {
    load() {
      return readPins(storage);
    },
    setPinned(sessionId, pinned) {
      const target = sessionId.trim();
      if (!target) {
        return false;
      }
      writePins(storage, applySessionPin(readPins(storage), target, pinned));
      return pinned;
    },
    toggle(sessionId) {
      const target = sessionId.trim();
      if (!target) {
        return false;
      }
      const current = readPins(storage);
      const next = !current.includes(target);
      writePins(storage, applySessionPin(current, target, next));
      return next;
    },
    isPinned(sessionId) {
      const target = sessionId.trim();
      return target.length > 0 && readPins(storage).includes(target);
    },
  };
}

/** 进程级置顶持久化实例 */
let singleton: SessionPinPersistence | null = null;

/** 获取置顶持久化实例 */
export function getSessionPinPersistence(): SessionPinPersistence {
  if (!singleton) {
    singleton = createSessionPinPersistence();
  }
  return singleton;
}

/** 读取全部置顶会话 id（会话列表排序入口） */
export function loadPinnedSessionIds(): string[] {
  return getSessionPinPersistence().load();
}

/**
 * 严格清除一批会话的置顶标记。
 *
 * 与普通置顶写入不同，这里把存储读写错误交给调用方，供归档等需要补偿回滚的流程使用。
 * @param sessionIds 要从置顶列表移除的会话 id
 */
export function clearSessionPinsStrict(sessionIds: readonly string[]): void {
  /** 归一后的待移除会话集合 */
  const targets = new Set(sessionIds.map((id) => id.trim()).filter(Boolean));
  if (targets.size === 0) {
    return;
  }
  /** 置顶存储的直接入口：读写失败必须抛出，不能被静默吞掉 */
  const storage = getIdeSessionPinStore();
  /** 当前置顶列表 */
  const current = normalizePinnedSessionIds(storage.get(StoreStorageKey.IdeYunaSessionPins));
  /** 移除目标后的置顶列表 */
  const next = current.filter((id) => !targets.has(id));
  if (next.length !== current.length) {
    storage.set(StoreStorageKey.IdeYunaSessionPins, next);
  }
}

/** 设置单个会话置顶状态 */
export function setSessionPinned(sessionId: string, pinned: boolean): boolean {
  return getSessionPinPersistence().setPinned(sessionId, pinned);
}

/** 重置进程级实例（测试用） */
export function resetSessionPinPersistenceForTest(): void {
  singleton = null;
  const container = globalThis as Record<string, unknown>;
  delete container[IDE_SESSION_PINS_GLOBAL_KEY];
}
