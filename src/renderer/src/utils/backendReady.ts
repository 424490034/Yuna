// 后端就绪状态单例（渲染进程侧）
// 主进程发来 backend:ready 信号时标记为就绪，供 axios 拦截器 / IPC 调用等待，
// 规避冷启动阶段后端尚未就绪导致的请求竞态（handler 未注册 / 服务未启动）。
// 本模块自带主进程就绪信号订阅：轻量入口（壁纸/截图/桌宠/录屏）不含 Home 页面，
// 若只依赖 Home 标记就绪，这些窗口的每次请求都会空等超时才放行。

// 是否已就绪
let backendReady = false;

// 等待就绪的 resolver 列表
let waiters: Array<() => void> = [];

// 是否已完成主进程就绪信号订阅（保证只注册一次）
let readySignalBound = false;

// 主进程就绪通道名（本地字面量声明，避免轻量入口为两个字符串引入 main/consts 依赖）
const BACKEND_READY_CHANNEL = 'backend:ready';
const BACKEND_IS_READY_CHANNEL = 'backend:is-ready';

// 预加载脚本注入的 IPC 桥接（最小声明，避免依赖全局类型注入）
type ElectronIpcBridge = {
  ipcRenderer?: {
    on: (channel: string, func: (...args: unknown[]) => void) => () => void;
    invokeMessage: (channel: string, args?: unknown[]) => Promise<unknown>;
  };
};

/** 获取预加载 IPC 桥接；非 Electron 渲染环境返回 undefined */
const getElectronBridge = (): ElectronIpcBridge | undefined => {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { electron?: ElectronIpcBridge }).electron;
};

/**
 * 标记后端已就绪（幂等，仅首次生效）
 */
export const markBackendReady = (): void => {
  if (backendReady) return;
  backendReady = true;
  const pending = waiters;
  waiters = [];
  pending.forEach((resolve) => resolve());
};

/**
 * 查询后端是否已就绪
 */
export const isBackendReady = (): boolean => backendReady;

/**
 * 绑定主进程后端就绪信号（幂等）
 * 订阅 backend:ready 推送覆盖「订阅后才就绪」，invoke 查询覆盖「就绪早于订阅，推送已丢失」
 */
export const ensureBackendReadySignal = (): void => {
  if (readySignalBound) return;
  readySignalBound = true;
  const ipcRenderer = getElectronBridge()?.ipcRenderer;
  if (!ipcRenderer) return;
  ipcRenderer.on(BACKEND_READY_CHANNEL, () => markBackendReady());
  void ipcRenderer
    .invokeMessage(BACKEND_IS_READY_CHANNEL)
    .then((ready: unknown) => {
      if (ready === true) markBackendReady();
    })
    .catch(() => {
      // info 查询失败不阻断：保留推送通道与超时兜底
    });
};

/**
 * 等待后端就绪；已就绪立即返回，未就绪则等待标记或超时兜底
 * @param timeoutMs - 超时时间（毫秒），超时后放行避免阻塞请求
 */
export const waitBackendReady = (timeoutMs = 15000): Promise<void> => {
  // info 首次等待时补注册信号订阅，任何入口（含轻量窗口）都不会漏掉就行信号
  ensureBackendReadySignal();
  if (backendReady) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;

    // 统一收尾：清除定时器、移除 waiter、resolve
    const done = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const idx = waiters.indexOf(done);
      if (idx >= 0) waiters.splice(idx, 1);
      resolve();
    };

    const timer = setTimeout(done, timeoutMs);
    waiters.push(done);
  });
};
