/**
 * @jest-environment jsdom
 */
/**
 * syncedConfig 用例：条目生命周期、激活隔离、批量 set 后统一 notify、
 * JSON 结构相等比较与包名表 API。
 */
import {
  applySyncedConfigs,
  getOrCreateSyncedConfigEntry,
  peekSyncedConfigEntry,
  resetSyncedConfigsForTest,
  resolveConfigByPackage,
  sameSyncedJson,
  SyncedConfigEntry,
  type SyncedConfigRef,
} from '../syncedConfig';

/** 从只读 Config 对象取字段引用（测试用） */
function refOf<T>(config: object, field: string): SyncedConfigRef<T> {
  return (config as Record<string, SyncedConfigRef<T>>)[field];
}

beforeEach(() => {
  resetSyncedConfigsForTest();
});

describe('sameSyncedJson', () => {
  it('原始值严格相等，对象键序无关', () => {
    expect(sameSyncedJson(1, 1)).toBe(true);
    expect(sameSyncedJson('a', 'b')).toBe(false);
    expect(sameSyncedJson({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 })).toBe(true);
    expect(sameSyncedJson({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
  });

  it('数组与对象不相等，键数不同不相等', () => {
    expect(sameSyncedJson([], {})).toBe(false);
    expect(sameSyncedJson({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameSyncedJson(null, {})).toBe(false);
  });
});

describe('SyncedConfigEntry', () => {
  it('空条目 empty 为 true，init 后 update 更新当前激活字段', () => {
    const entry = new SyncedConfigEntry({});
    expect(entry.empty).toBe(true);
    expect(entry.config).toBeUndefined();

    const config = entry.activate();
    expect(entry.empty).toBe(true);
    expect(entry.config).toBe(config);
    const ref = refOf<string | undefined>(config, 'mode');
    expect(ref.get()).toBeUndefined();

    entry.update({ mode: 'fast' });
    expect(entry.empty).toBe(false);
    expect(ref.get()).toBe('fast');
    expect(ref.getSnapshot()).toBe('fast');
    expect(Object.isFrozen(entry)).toBe(false);

    // info 对象值递归冻结：外部修改不影响已存值
    entry.update({ nested: { list: [1, 2] } });
    const nested = refOf<{ list: number[] }>(config, 'nested');
    expect(Object.isFrozen(nested.get())).toBe(true);
    expect(Object.isFrozen(nested.get().list)).toBe(true);
  });

  it('一次 update 先写全部变化字段再统一通知，值未变化不通知', () => {
    const entry = new SyncedConfigEntry({ a: 1, b: 2 });
    const config = entry.activate();
    const a = refOf<number>(config, 'a');
    const b = refOf<number>(config, 'b');
    const seen: Array<[number, number]> = [];
    a.subscribe(() => seen.push([a.get(), b.get()]));
    b.subscribe(() => seen.push([a.get(), b.get()]));

    // info 两个字段同时变化：通知回调内读到的两个字段都已是新值
    entry.update({ a: 10, b: 20 });
    expect(seen).toEqual([
      [10, 20],
      [10, 20],
    ]);
    expect(a.get()).toBe(10);
    expect(b.get()).toBe(20);

    // info 未变化不触发通知
    entry.update({ a: 10, b: 20 });
    expect(seen).toHaveLength(2);
  });

  it('仅变化字段通知（未变化字段订阅者不触发）', () => {
    const entry = new SyncedConfigEntry({ a: 1, b: 2 });
    const config = entry.activate();
    const a = refOf<number>(config, 'a');
    const b = refOf<number>(config, 'b');
    const aListener = jest.fn();
    const bListener = jest.fn();
    a.subscribe(aListener);
    b.subscribe(bListener);

    entry.update({ a: 1, b: 3 });
    expect(aListener).not.toHaveBeenCalled();
    expect(bListener).toHaveBeenCalledTimes(1);
  });

  it('新激活拥有独立 Config 对象，上一激活释放后不再接收写入', () => {
    const entry = new SyncedConfigEntry({ mode: 'a' });
    const first = entry.activate();
    const firstRef = refOf<string>(first, 'mode');
    const firstListener = jest.fn();
    firstRef.subscribe(firstListener);

    // info 释放后旧 Config 不接收后续更新，值停在释放时
    entry.release(first);
    entry.update({ mode: 'b' });
    expect(firstRef.get()).toBe('a');
    expect(firstListener).not.toHaveBeenCalled();
    expect(entry.config).toBeUndefined();

    const second = entry.activate();
    expect(second).not.toBe(first);
    const secondRef = refOf<string>(second, 'mode');
    expect(secondRef.get()).toBe('b');
    entry.update({ mode: 'c' });
    expect(secondRef.get()).toBe('c');
    expect(entry.config).toBe(second);
  });

  it('release 传过期 Config 不影响当前激活', () => {
    const entry = new SyncedConfigEntry({});
    const first = entry.activate();
    const second = entry.activate();
    entry.release(first);
    expect(entry.config).toBe(second);
    entry.release();
    expect(entry.config).toBeUndefined();
  });

  it('Config 对象只读且按当前字段枚举', () => {
    const entry = new SyncedConfigEntry({ a: 1, b: 2 });
    const config = entry.activate() as Record<string, unknown>;
    expect(() => {
      config.a = 3;
    }).toThrow();
    expect('a' in config).toBe(true);
    expect('missing' in config).toBe(false);
    expect(Object.keys(config).sort()).toEqual(['a', 'b']);
    const descriptor = Object.getOwnPropertyDescriptor(config, 'a');
    expect(descriptor?.enumerable).toBe(true);
    expect(typeof refOf<number>(config, 'a').subscribe).toBe('function');
  });

  it('退订后不再收到通知', () => {
    const entry = new SyncedConfigEntry({ a: 1 });
    const config = entry.activate();
    const a = refOf<number>(config, 'a');
    const listener = jest.fn();
    const unsubscribe = a.subscribe(listener);
    unsubscribe();
    entry.update({ a: 2 });
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('包名表 API', () => {
  it('applySyncedConfigs 按包名更新条目，缺省 config 更新为空对象', () => {
    applySyncedConfigs([
      { packageName: 'pkg-a', config: { mode: 'fast' } },
      { packageName: 'pkg-b' },
      { config: { ignored: true } },
    ]);
    expect(peekSyncedConfigEntry('pkg-a')?.empty).toBe(false);
    expect(peekSyncedConfigEntry('pkg-b')?.empty).toBe(true);
    expect(peekSyncedConfigEntry('')).toBeUndefined();
  });

  it('getOrCreate 复用同条目，resolveConfigByPackage 仅返回已激活 Config', () => {
    const entry = getOrCreateSyncedConfigEntry('pkg-a');
    entry.update({ mode: 'fast' });
    expect(resolveConfigByPackage('pkg-a')).toBeUndefined();
    const config = entry.activate();
    expect(resolveConfigByPackage('pkg-a')).toBe(config);
    expect(resolveConfigByPackage('unknown')).toBeUndefined();
  });

  it('resetSyncedConfigsForTest 清空全部条目', () => {
    getOrCreateSyncedConfigEntry('pkg-a').update({ a: 1 });
    resetSyncedConfigsForTest();
    expect(peekSyncedConfigEntry('pkg-a')).toBeUndefined();
  });
});
