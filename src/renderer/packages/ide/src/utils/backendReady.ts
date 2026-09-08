/** ide 独立页面 — 后端就绪状态单例（渲染进程侧） */
// 主进程发来 backend:ready 信号时标记为就绪，供 axios 拦截器 / IPC 调用等待，
// 规避冷启动阶段后端尚未就绪导致的请求竞态（handler 未注册 / 服务未启动）。

// 是否已就绪
let backendReady = false;

// 等待就绪的 resolver 列表
let waiters: Array<() => void> = [];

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

// info 接入主进程就绪信号：订阅 backend:ready 推送 + 主动查询 backend:is-ready（防推送早于监听注册丢失）
if (typeof window !== 'undefined' && window.electron?.ipcRenderer) {
  window.electron.ipcRenderer.once('backend:ready', () => markBackendReady());
  window.electron.ipcRenderer
    .invokeMessage('backend:is-ready')
    .then((ready: unknown) => {
      if (ready === true) markBackendReady();
    })
    .catch(() => {
      /* 查询失败留给推送或超时兜底 */
    });
}

/** 等待后端就绪；已就绪立即返回，未就绪则等待标记或超时兜底 */
export const waitBackendReady = (timeoutMs = 15000): Promise<void> => {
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
