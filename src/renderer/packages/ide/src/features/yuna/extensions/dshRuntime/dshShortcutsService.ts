/**
 * dshShortcutsService — DSH 客户端快捷键服务（ctx.shortcuts）的宿主实现。
 *
 * 持有窗口级命令存储、快照缓存与订阅者，向插件提供命令注册、键帽目录、
 * 配置编辑面，并把窗口 keydown 事件派发给命中命令（实现见 dshShortcutDispatch）。
 */
import { detectDshShortcutPlatform } from './dshShortcutBinding';
import type {
  DshShortcutCatalogEntry,
  DshShortcutConfigSnapshot,
  DshShortcutFixedCatalogEntry,
  DshShortcutFixedInput,
  DshShortcutObservable,
  DshShortcutPlatform,
  DshShortcutProfile,
  DshShortcutRuntime,
  DshShortcutsService,
} from './dshShortcutContracts';
import { createShortcutKeydownHandler } from './dshShortcutDispatch';
import {
  buildDshShortcutDispatchIndex,
  type DshShortcutDispatchIndex,
} from './dshShortcutDispatchIndex';
import {
  applyShortcutEdit,
  describeShortcutBinding,
  registerFixedShortcutCommand,
  registerShortcutCommand,
} from './dshShortcutStoreOps';
import {
  buildFixedShortcutCatalog,
  buildShortcutCatalog,
  buildShortcutConfigSnapshot,
  createDshShortcutStoreState,
} from './dshShortcutCatalogOps';

/** 创建服务选项（测试可覆盖平台与窗口） */
export interface DshShortcutsServiceOptions {
  /** 应用壳层 */
  runtime?: DshShortcutRuntime;
  /** 设备平台 */
  platform?: DshShortcutPlatform;
  /** 监听键盘事件的窗口 */
  targetWindow?: Window;
  /** 是否在捕获阶段监听；应用级命令可先于编辑器处理 */
  capture?: boolean;
}

/** 构建可订阅快照对象 */
function createShortcutObservable<T>(
  read: () => T,
  listeners: Set<() => void>,
): DshShortcutObservable<T> {
  return {
    getSnapshot: read,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * 创建快捷键服务实例
 *
 * @param options 可选平台与窗口覆盖
 * @returns 快捷键服务
 */
export function createDshShortcutsService(options: DshShortcutsServiceOptions = {}): DshShortcutsService {
  /** 应用壳层 */
  const runtime: DshShortcutRuntime = options.runtime ?? 'desktop';
  /** 设备平台 */
  const platform: DshShortcutPlatform = options.platform ?? detectDshShortcutPlatform();
  /** 当前生效 profile */
  const profile: DshShortcutProfile = `${runtime}:${platform}`;
  /** 键盘监听窗口 */
  const targetWindow = options.targetWindow ?? (typeof window === 'undefined' ? undefined : window);
  /** 键盘监听阶段 */
  const capture = options.capture !== false;
  /** 共享存储状态 */
  const state = createDshShortcutStoreState();
  /** 固定输入观察者 */
  const fixedInputListeners = new Set<(input: DshShortcutFixedInput) => void>();
  /** 目录订阅者 */
  const catalogListeners = new Set<() => void>();
  /** 配置订阅者 */
  const configListeners = new Set<() => void>();
  /** 固定目录订阅者 */
  const fixedCatalogListeners = new Set<() => void>();
  /** 目录快照缓存 */
  let catalogCache: readonly DshShortcutCatalogEntry[] | null = null;
  /** 配置快照缓存 */
  let configCache: DshShortcutConfigSnapshot | null = null;
  /** 固定目录快照缓存 */
  let fixedCache: readonly DshShortcutFixedCatalogEntry[] | null = null;
  /** 当前预计算的派发索引 */
  let dispatchIndex: DshShortcutDispatchIndex = buildDshShortcutDispatchIndex(state, profile, platform);
  /** 派发索引是否需要按最新存储状态重建 */
  let dispatchDirty = false;
  /** 是否已经安排微任务通知订阅方 */
  let notificationScheduled = false;
  /** 服务是否已经销毁 */
  let disposed = false;

  /** 读取派发索引；键盘事件先到微任务前也能立即看到最新注册 */
  const readDispatchIndex = (): DshShortcutDispatchIndex => {
    if (dispatchDirty) {
      dispatchIndex = buildDshShortcutDispatchIndex(state, profile, platform);
      dispatchDirty = false;
    }
    return dispatchIndex;
  };

  /** 合并同一轮同步写入，只向外部 store 订阅方广播一次 */
  const flushNotifications = (): void => {
    notificationScheduled = false;
    if (disposed) return;
    readDispatchIndex();
    for (const listener of [...catalogListeners, ...configListeners, ...fixedCatalogListeners]) {
      listener();
    }
  };

  /** 失效缓存并安排一次微任务广播 */
  const notify = (): void => {
    catalogCache = null;
    configCache = null;
    fixedCache = null;
    dispatchDirty = true;
    if (disposed || notificationScheduled) return;
    notificationScheduled = true;
    queueMicrotask(flushNotifications);
  };

  /** 读取目录快照（带缓存） */
  const readCatalog = (): readonly DshShortcutCatalogEntry[] => {
    if (catalogCache === null) {
      catalogCache = buildShortcutCatalog(state, profile, platform);
    }
    return catalogCache;
  };

  /** 读取配置快照（带缓存） */
  const readConfig = (): DshShortcutConfigSnapshot => {
    if (configCache === null) {
      configCache = buildShortcutConfigSnapshot(state, profile);
    }
    return configCache;
  };

  /** 读取固定目录快照（带缓存） */
  const readFixedCatalog = (): readonly DshShortcutFixedCatalogEntry[] => {
    if (fixedCache === null) {
      fixedCache = buildFixedShortcutCatalog(state, platform);
    }
    return fixedCache;
  };

  /** 窗口 keydown 监听器 */
  const handleKeyDown = createShortcutKeydownHandler({
    state,
    fixedInputListeners,
    readIndex: readDispatchIndex,
  });
  if (targetWindow !== undefined) {
    targetWindow.addEventListener('keydown', handleKeyDown, capture);
  }

  return {
    runtime,
    platform,
    stopSequenceMs: 500,
    catalog: createShortcutObservable(readCatalog, catalogListeners),
    config: createShortcutObservable(readConfig, configListeners),
    fixedCatalog: createShortcutObservable(readFixedCatalog, fixedCatalogListeners),
    register: (command) => {
      /** 底表注销闭包 */
      const dispose = registerShortcutCommand(state, command, profile, platform);
      notify();
      return () => {
        dispose();
        notify();
      };
    },
    registerFixed: (command) => {
      /** 底表注销闭包 */
      const dispose = registerFixedShortcutCommand(state, command, platform);
      notify();
      return () => {
        dispose();
        notify();
      };
    },
    observeFixedInput: (listener) => {
      fixedInputListeners.add(listener);
      return () => fixedInputListeners.delete(listener);
    },
    describeBinding: (binding) => describeShortcutBinding(state, binding, profile, platform),
    edit: async (edit, revision) => {
      /** 保存结果 */
      const result = applyShortcutEdit(state, edit, revision, profile, platform);
      if (result.status === 'saved') {
        notify();
        return { status: result.status, snapshot: readConfig() };
      }
      return result;
    },
    recording: (active: boolean): Promise<void> => {
      void active;
      return Promise.resolve();
    },
    closeWindow: (): Promise<void> =>
      Promise.reject(new Error('dsh-shortcuts: closeWindow 未提供宿主桥')),
    dispose: () => {
      disposed = true;
      targetWindow?.removeEventListener('keydown', handleKeyDown, capture);
      state.commands.clear();
      state.fixedCommands.clear();
      state.overrides.clear();
      fixedInputListeners.clear();
      catalogListeners.clear();
      configListeners.clear();
      fixedCatalogListeners.clear();
      catalogCache = null;
      configCache = null;
      fixedCache = null;
    },
  };
}

/** 进程级快捷键服务单例 */
let shortcutsServiceSingleton: DshShortcutsService | null = null;

/**
 * 读取进程级快捷键服务
 *
 * @returns 快捷键服务
 */
export function getDshShortcutsService(): DshShortcutsService {
  if (shortcutsServiceSingleton === null) {
    shortcutsServiceSingleton = createDshShortcutsService({ capture: true });
  }
  return shortcutsServiceSingleton;
}

/** 复位单例（测试隔离用） */
export function resetDshShortcutsServiceForTest(): void {
  shortcutsServiceSingleton?.dispose();
  shortcutsServiceSingleton = null;
}
