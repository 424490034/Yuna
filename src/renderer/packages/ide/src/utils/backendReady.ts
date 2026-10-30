/** ide 独立页面 — 后端就绪状态单例（渲染进程侧） */
// 主进程发来 backend:ready 信号时标记为就绪，供 axios 拦截器 / IPC 调用等待，
// 规避冷启动阶段后端尚未就绪导致的请求竞态（handler 未注册 / 服务未启动）。
// 本模块加载期不做任何 IPC 访问：监听注册与就绪查询延迟到 ensureBackendReady() 首次调用。

// 是否已就绪
let backendReady = false;

// 等待就绪的 resolver 列表
let waiters: Array<() => void> = [];

// 是否已完成主进程就绪信号订阅（保证只注册一次）
let readySignalBound = false;

/** 预加载脚本注入的 IPC 桥接（本地最小声明，避免依赖全局类型注入） */
type ElectronIpcBridge = {
  ipcRenderer?: {
    once: (channel: string, func: (...args: unknown[]) => void) => void;
    invokeMessage: (channel: string, args?: unknown[]) => Promise<unknown>;
  };
};

/** 获取预加载 IPC 桥接；非 Electron 渲染环境返回 undefined */
const getIpcRenderer = (): ElectronIpcBridge['ipcRenderer'] => {
  if (typeof window === 'undefined') return undefined;
  const bridge = (window as unknown as { electron?: ElectronIpcBridge })
    .electron;
  return bridge?.ipcRenderer;
};

/** 标记后端已就绪（幂等，仅首次生效） */
export const markBackendReady = (): void => {
  if (backendReady) return;
  backendReady = true;
  const pending = waiters;
  waiters = [];
  pending.forEach((resolve) => resolve());
};

/** 查询后端是否已就绪 */
export const isBackendReady = (): boolean => backendReady;

/** 绑定主进程就绪信号：订阅 backend:ready 推送 + 主动查询 backend:is-ready */
const bindBackendReadySignal = (): void => {
  const ipcRenderer = getIpcRenderer();
  if (!ipcRenderer) return;
  ipcRenderer.once('backend:ready', () => markBackendReady());
  ipcRenderer
    .invokeMessage('backend:is-ready')
    .then((ready: unknown) => {
      if (ready === true) markBackendReady();
    })
    .catch(() => {
      /* 查询失败留给推送或超时兜底 */
    });
};

/** 确保后端就绪信号已订阅（幂等；首次调用才注册 IPC 监听/查询） */
export function ensureBackendReady(): void {
  if (readySignalBound) return;
  readySignalBound = true;
  bindBackendReadySignal();
}

/** 等待后端就绪；已就绪立即返回，未就绪则等待标记或超时兜底 */
export const waitBackendReady = (timeoutMs = 15000): Promise<void> => {
  // info 首次等待时补注册信号订阅，保持既有语义（未显式初始化也不会漏掉就绪信号）
  ensureBackendReady();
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
