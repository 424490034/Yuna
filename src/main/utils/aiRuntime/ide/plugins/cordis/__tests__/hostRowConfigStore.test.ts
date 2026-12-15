/**
 * @jest-environment node
 */
// info 宿主组合行配置测试：默认值合并 / 字段校验 / 持久化 / 旧电脑操作开关一次性迁移
jest.mock('electron-store', () => {
  /** 内存版 store（替代 electron-store 的磁盘实现） */
  return class MemoryStore {
    /** 内存数据 */
    private data: Record<string, unknown> = {};

    /** 读取单键 */
    get(key: string): unknown {
      return this.data[key];
    }

    /** 写入单键 */
    set(key: string, value: unknown): void {
      this.data[key] = value;
    }
  };
});

import { StoreStorageKey } from '../../../../../../consts';
import {
  IDE_YUNA_SETTINGS_GLOBAL_KEY,
  getIdeYunaSettingsStore,
} from '../../../chat/ideYunaSettingsStore';
import {
  getHostRowConfigDefaults,
  getHostRowConfigPanel,
  isKnownHostRowConfig,
  persistHostRowConfig,
  readHostRowConfig,
  resetHostRowConfigForTest,
  resolveHostRowConfig,
  runLegacyComputerEnabledMigration,
  saveHostRowConfig,
} from '../hostRowConfigStore';

/** volatile 活引用协议符号（与官方 Schemastery 一致） */
const VOLATILE_WRITE = Symbol.for('cosmokit.volatile.write');

/** 构造 volatile 活引用 */
function volatileRef<T>(value: T): T {
  return { get: () => value, [VOLATILE_WRITE]: () => undefined } as unknown as T;
}

/** 写入旧版设置存储的能力开关快照 */
function writeLegacyCapabilities(capabilities: unknown): void {
  const legacy = getIdeYunaSettingsStore();
  legacy.set(StoreStorageKey.IdeYunaSettingsStore, { capabilities });
}

/** 重置宿主行存储与旧版设置存储单例 */
function resetStores(): void {
  resetHostRowConfigForTest();
  delete (globalThis as Record<string, unknown>)[IDE_YUNA_SETTINGS_GLOBAL_KEY];
}

describe('hostRowConfigStore', () => {
  beforeEach(() => {
    resetStores();
  });

  it('ui-cua 默认配置与官方行缺省一致', () => {
    expect(isKnownHostRowConfig('ui-cua')).toBe(true);
    expect(isKnownHostRowConfig('unknown-row')).toBe(false);
    expect(readHostRowConfig('ui-cua')).toEqual({
      enabled: false,
      blockSystemInput: true,
      blockPreview: false,
      blockAnimations: false,
    });
    expect(readHostRowConfig('unknown-row')).toBeUndefined();
  });

  it('保存布尔字段后读回合并默认值，未知字段忽略', () => {
    const saved = saveHostRowConfig('ui-cua', {
      enabled: true,
      blockPreview: true,
    });
    expect(saved.ok).toBe(true);
    expect(saved.values).toEqual({
      enabled: true,
      blockSystemInput: true,
      blockPreview: true,
      blockAnimations: false,
    });
    expect(readHostRowConfig('ui-cua')).toEqual(saved.values);
  });

  it('字段类型非法时拒绝保存且不污染已持久化值', () => {
    const invalid = saveHostRowConfig('ui-cua', { enabled: 'yes' });
    expect(invalid.ok).toBe(false);
    expect(invalid.errors).toEqual(['invalid enabled: expected boolean']);
    expect(readHostRowConfig('ui-cua')?.enabled).toBe(false);
    expect(resolveHostRowConfig('unknown-row', {}).errors).toEqual(['unknown-host-row']);
  });

  it('persistHostRowConfig 展开 volatile 活引用后落盘', () => {
    const written = persistHostRowConfig('ui-cua', {
      enabled: volatileRef(true),
      blockAnimations: volatileRef(true),
    });
    expect(written).toBe(true);
    expect(readHostRowConfig('ui-cua')).toMatchObject({
      enabled: true,
      blockAnimations: true,
    });
  });

  it('面板数据返回字段元数据与生效值', () => {
    const panel = getHostRowConfigPanel('ui-cua');
    expect(panel?.fields.map((field) => field.key)).toEqual([
      'enabled',
      'blockSystemInput',
      'blockPreview',
      'blockAnimations',
    ]);
    expect(panel?.values).toEqual(getHostRowConfigDefaults('ui-cua'));
    expect(getHostRowConfigPanel('unknown-row')).toBeUndefined();
  });
});

describe('hostRowConfigStore 旧电脑开关迁移', () => {
  beforeEach(() => {
    resetStores();
  });

  it('旧值 true 迁移为 ui-cua.enabled=true 且返回已升级', () => {
    writeLegacyCapabilities({ computerEnabled: true });
    expect(readHostRowConfig('ui-cua')?.enabled).toBe(true);
    // info 迁移标记已写入：再次执行不再重复升级
    expect(runLegacyComputerEnabledMigration()).toBe(false);
  });

  it('旧值 false 或缺省不升级，保持默认关闭', () => {
    writeLegacyCapabilities({ computerEnabled: false });
    expect(readHostRowConfig('ui-cua')?.enabled).toBe(false);
    expect(runLegacyComputerEnabledMigration()).toBe(false);

    resetStores();
    writeLegacyCapabilities({ browserEngine: 'external' });
    expect(readHostRowConfig('ui-cua')?.enabled).toBe(false);
  });

  it('旧值非法类型不升级', () => {
    for (const legacyValue of ['yes', 1, null, {}]) {
      resetStores();
      writeLegacyCapabilities({ computerEnabled: legacyValue });
      expect(readHostRowConfig('ui-cua')?.enabled).toBe(false);
    }
    resetStores();
    writeLegacyCapabilities('not-object');
    expect(readHostRowConfig('ui-cua')?.enabled).toBe(false);
  });

  it('迁移只执行一次：用户随后关闭 CUA 不会被旧键重新开启', () => {
    writeLegacyCapabilities({ computerEnabled: true });
    expect(readHostRowConfig('ui-cua')?.enabled).toBe(true);
    const closed = saveHostRowConfig('ui-cua', {
      enabled: false,
      blockSystemInput: true,
      blockPreview: false,
      blockAnimations: false,
    });
    expect(closed.ok).toBe(true);
    // info 旧键仍为 true，但迁移标记阻止再次开启
    expect(readHostRowConfig('ui-cua')?.enabled).toBe(false);
    expect(runLegacyComputerEnabledMigration()).toBe(false);
  });

  it('已持久化 ui-cua.enabled=true 时迁移返回 false（只升不降）', () => {
    persistHostRowConfig('ui-cua', { enabled: true });
    writeLegacyCapabilities({ computerEnabled: true });
    expect(runLegacyComputerEnabledMigration()).toBe(false);
    expect(readHostRowConfig('ui-cua')?.enabled).toBe(true);
  });
});
