/**
 * terminalSettingsCore — 终端设置读写共享核
 *
 * 存储：IdeYunaSettingsStore 快照顶层 terminal: { idleReapMinutes? }
 * 语义：空闲回收分钟数（默认 10；0 = 禁用空闲回收，仅保留孤儿回收）
 * 读取：形状守卫 + 归一（非法回落默认 10；负数归一为 0 = 禁用）
 */

/** 空闲回收默认分钟数（用户需求：默认 10 分钟） */
export const TERMINAL_IDLE_REAP_DEFAULT_MINUTES = 10;

/** 终端设置形状 */
export type TerminalSettings = {
  /** 空闲回收分钟数（无订阅者会话超过该时长回收；0 = 禁用） */
  idleReapMinutes: number;
};

/** 归一（非法回落默认 10；负数归一为 0 禁用；上限 7 天防误填） */
export function normalizeTerminalSettings(raw: unknown): TerminalSettings {
  const rec =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const m = rec.idleReapMinutes;
  const minutes =
    typeof m === 'number' && Number.isFinite(m)
      ? Math.min(Math.max(Math.floor(m), 0), 10_080)
      : TERMINAL_IDLE_REAP_DEFAULT_MINUTES;
  return { idleReapMinutes: minutes };
}

/** 读取 IDE 设置快照：优先进程内 store（写入即时可见），再回落磁盘快照 */
function readIdeSnapshot(): Record<string, unknown> | undefined {
  try {
    // info 惰性 require：settingsRpc 携带主进程完整启动链，静态引入会拖垮纯 Node 测试环境
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { settingsStore } = require('../../../nodeServer/server/ideAsync/settingsRpc') as {
      settingsStore: { get: (k: string) => unknown };
    };
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { StoreStorageKey } = require('../../../../consts') as {
      StoreStorageKey: Record<string, string>;
    };
    const live = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown> | undefined;
    if (live) {
      return live;
    }
  } catch {
    /* store 不可用时回落磁盘 */
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { readIdeSettingsFromDisk } = require('../../../nodeServer/server/ideAsync/settingsRpc') as {
    readIdeSettingsFromDisk: () => Record<string, unknown> | undefined;
  };
  return readIdeSettingsFromDisk();
}

/** 从 ide settings 快照读取终端设置（未配置返回默认） */
export function readTerminalSettings(): TerminalSettings {
  return normalizeTerminalSettings(readIdeSnapshot()?.terminal);
}

/**
 * 合并写入终端设置：现值 + 补丁（仅显式字段覆盖）→ 归一 → 落盘
 * @param rawPatch 部分补丁对象
 */
export function writeTerminalSettings(rawPatch: unknown): TerminalSettings {
  const current = readTerminalSettings();
  const rec =
    rawPatch && typeof rawPatch === 'object' && !Array.isArray(rawPatch)
      ? (rawPatch as Record<string, unknown>)
      : {};
  const merged = {
    idleReapMinutes:
      rec.idleReapMinutes !== undefined ? rec.idleReapMinutes : current.idleReapMinutes,
  };
  const settings = normalizeTerminalSettings(merged);
  // info 惰性 require：同读取端
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { settingsStore } = require('../../../nodeServer/server/ideAsync/settingsRpc') as {
    settingsStore: { get: (k: string) => unknown; set: (k: string, v: unknown) => void };
  };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { StoreStorageKey } = require('../../../../consts') as {
    StoreStorageKey: Record<string, string>;
  };
  const snapshot =
    (settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as Record<string, unknown> | undefined) ?? {};
  settingsStore.set(StoreStorageKey.IdeYunaSettingsStore, {
    ...snapshot,
    terminal: settings,
  });
  // info 失效磁盘读取缓存：其他按磁盘快照读设置的分支即时看到新值
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { invalidateJsonFileCache } = require('../../../nodeServer/server/ideAsync/settingsDiskCache') as {
      invalidateJsonFileCache: () => void;
    };
    invalidateJsonFileCache();
  } catch {
    /* 缓存失效失败不阻塞保存 */
  }
  return settings;
}
