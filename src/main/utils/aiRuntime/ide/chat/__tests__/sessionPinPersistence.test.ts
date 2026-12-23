/**
 * 会话置顶持久化测试：往返、脏数据兜底与写入失败静默。
 */
import { StoreStorageKey } from '../../../../../consts';
import {
  clearSessionPinsStrict,
  createSessionPinPersistence,
  loadPinnedSessionIds,
  resetSessionPinPersistenceForTest,
  setSessionPinned,
} from '../sessionPinPersistence';
import { IDE_SESSION_PINS_GLOBAL_KEY } from '../sessionPinStore';

/** 内存存储替身 */
function createMemoryStorage(initial?: unknown): {
  storage: { get: (key: string) => unknown; set: (key: string, value: unknown) => void };
  values: Map<string, unknown>;
} {
  const values = new Map<string, unknown>();
  if (initial !== undefined) {
    values.set(StoreStorageKey.IdeYunaSessionPins, initial);
  }
  return {
    values,
    storage: {
      get: (key: string) => values.get(key),
      set: (key: string, value: unknown) => {
        values.set(key, value);
      },
    },
  };
}

describe('sessionPinPersistence', () => {
  beforeEach(() => {
    resetSessionPinPersistenceForTest();
  });

  it('设置/切换/取消置顶可往返读取', () => {
    const { storage } = createMemoryStorage();
    const pins = createSessionPinPersistence(storage);
    expect(pins.load()).toEqual([]);
    expect(pins.setPinned('t1', true)).toBe(true);
    expect(pins.setPinned('t2', true)).toBe(true);
    expect(pins.load()).toEqual(['t2', 't1']);
    expect(pins.isPinned('t1')).toBe(true);
    expect(pins.toggle('t1')).toBe(false);
    expect(pins.load()).toEqual(['t2']);
  });

  it('脏数据兜底为空列表且空标识不写入', () => {
    const { storage } = createMemoryStorage({ bad: true });
    const pins = createSessionPinPersistence(storage);
    expect(pins.load()).toEqual([]);
    expect(pins.setPinned('   ', true)).toBe(false);
    expect(pins.load()).toEqual([]);
  });

  it('写入失败静默，读取仍按原值返回', () => {
    let value: unknown = ['t1'];
    const pins = createSessionPinPersistence({
      get: () => value,
      set: () => {
        throw new Error('disk full');
      },
    });
    expect(pins.setPinned('t2', true)).toBe(true);
    expect(pins.load()).toEqual(['t1']);
    value = ['t1'];
  });

  it('进程级单例共享同一存储实例', () => {
    setSessionPinned('thread-1', true);
    expect(loadPinnedSessionIds()).toEqual(['thread-1']);
    const container = globalThis as Record<string, unknown>;
    delete container[IDE_SESSION_PINS_GLOBAL_KEY];
  });

  it('严格清除置顶会写回剩余列表，写入失败则向调用方抛出', () => {
    const container = globalThis as Record<string, unknown>;
    const get = jest.fn(() => ['t1', 't2', 't3']);
    const set = jest.fn();
    container[IDE_SESSION_PINS_GLOBAL_KEY] = { get, set };
    clearSessionPinsStrict(['t1', 't3']);
    expect(set).toHaveBeenCalledWith(StoreStorageKey.IdeYunaSessionPins, ['t2']);

    set.mockImplementationOnce(() => {
      throw new Error('write failed');
    });
    expect(() => clearSessionPinsStrict(['t2'])).toThrow('write failed');
    delete container[IDE_SESSION_PINS_GLOBAL_KEY];
  });
});
