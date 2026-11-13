// info 设置热重载：变更事件节流合并、快照提交与订阅通知，读路径只取内存快照
import type { SettingsFileLayers } from './settingsScopeTypes';

// info 已提交快照
export interface SettingsHotReloadSnapshot {
  // info 单调递增版本号
  readonly revision: number;
  // info 层快照
  readonly layers: SettingsFileLayers;
}

// info 订阅回调
export type SettingsHotReloadListener = (snapshot: SettingsHotReloadSnapshot) => void;

// info 定时调度器抽象（测试注入手动实现）
export interface SettingsHotReloadScheduler {
  // info 排期一次回调
  schedule(callback: () => void, delayMs: number): unknown;
  // info 取消排期
  cancel(handle: unknown): void;
}

// info 热重载构造选项
export interface SettingsHotReloadOptions {
  // info 异步加载最新层快照
  load: () => Promise<SettingsFileLayers>;
  // info 合并窗口毫秒数（默认 200）
  debounceMs?: number;
  // info 定时调度器（默认使用 setTimeout）
  scheduler?: SettingsHotReloadScheduler;
  // info 加载失败回调（保留上一份快照）
  onError?: (error: unknown) => void;
}

// info 热重载对外接口
export interface SettingsHotReload {
  // info 订阅快照提交事件，返回退订函数
  subscribe(listener: SettingsHotReloadListener): () => void;
  // info 文件变更通知（节流合并后触发一次加载）
  notifyChanged(): void;
  // info 立即加载（并发调用共享同一在途任务）
  reloadNow(): Promise<SettingsHotReloadSnapshot | undefined>;
  // info 读取当前快照（纯内存，不触盘）
  current(): SettingsHotReloadSnapshot | undefined;
  // info 当前版本号
  revision(): number;
  // info 停止监听并释放资源
  dispose(): void;
}

// info 缺省调度器：setTimeout，并在支持时 unref 避免阻挡进程退出
const defaultScheduler: SettingsHotReloadScheduler = {
  schedule(callback, delayMs) {
    const handle = setTimeout(callback, delayMs);
    if (typeof handle === 'object' && handle !== null && 'unref' in handle) {
      (handle as { unref?: () => void }).unref?.();
    }
    return handle;
  },
  cancel(handle) {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

// info 创建热重载核心
export function createSettingsHotReloadCore(options: SettingsHotReloadOptions): SettingsHotReload {
  const scheduler = options.scheduler ?? defaultScheduler;
  const debounceMs = options.debounceMs ?? 200;
  const listeners = new Set<SettingsHotReloadListener>();

  // info 已提交快照与版本号
  let snapshot: SettingsHotReloadSnapshot | undefined;
  let revisionValue = 0;
  // info 待触发的节流定时器
  let timer: unknown = null;
  // info 在途加载任务
  let inFlight: Promise<void> | null = null;
  // info 加载期间又收到变更时补跑一次
  let rerun = false;
  let disposed = false;

  // info 提交快照并通知订阅者
  function commit(layers: SettingsFileLayers): void {
    if (disposed) {
      return;
    }
    revisionValue += 1;
    snapshot = { revision: revisionValue, layers };
    for (const listener of [...listeners]) {
      try {
        listener(snapshot);
      } catch {
        // info 单个订阅者异常不影响其它订阅者
      }
    }
  }

  // info 串行执行加载，补跑标记耗尽后退出
  async function execute(): Promise<void> {
    do {
      rerun = false;
      try {
        const layers = await options.load();
        commit(layers);
      } catch (error) {
        options.onError?.(error);
      }
    } while (rerun && !disposed);
  }

  // info 启动或复用当前在途加载
  function startFlush(): Promise<void> {
    if (disposed) {
      return Promise.resolve();
    }
    if (inFlight) {
      return inFlight;
    }
    inFlight = execute().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  // info 取消待触发的节流定时器
  function cancelTimer(): void {
    if (timer !== null) {
      scheduler.cancel(timer);
      timer = null;
    }
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notifyChanged() {
      if (disposed) {
        return;
      }
      // info 加载进行中收到变更：完成当前加载后补跑，避免丢失写入
      if (inFlight) {
        rerun = true;
        return;
      }
      if (timer !== null) {
        return;
      }
      timer = scheduler.schedule(() => {
        timer = null;
        void startFlush();
      }, debounceMs);
    },
    async reloadNow() {
      if (disposed) {
        return undefined;
      }
      cancelTimer();
      await startFlush();
      return snapshot;
    },
    current() {
      return snapshot;
    },
    revision() {
      return revisionValue;
    },
    dispose() {
      disposed = true;
      cancelTimer();
      listeners.clear();
    },
  };
}
