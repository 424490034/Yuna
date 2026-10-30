/** P0-12：backendReady 惰性 IPC 注册与幂等测试 */

// info 显式标记为模块作用域，避免与同仓测试文件的全局辅助函数重名
export {};

/** 安装 window.electron 访问探针，记录模块加载期是否被访问 */
const installElectronProbe = (): {
  electronAccessed: jest.Mock;
  once: jest.Mock;
  invokeMessage: jest.Mock;
} => {
  const once = jest.fn();
  const invokeMessage = jest.fn(() => Promise.resolve(false));
  const electronAccessed = jest.fn();
  Object.defineProperty(window, 'electron', {
    configurable: true,
    get: () => {
      electronAccessed();
      return { ipcRenderer: { once, invokeMessage } };
    },
  });
  return { electronAccessed, once, invokeMessage };
};

/** 清理 window.electron，避免用例间状态串扰 */
const cleanupElectron = (): void => {
  delete (window as unknown as { electron?: unknown }).electron;
};

/** 重新加载模块，获得干净的单例状态 */
const loadBackendReady = (): typeof import('../backendReady') =>
  jest.requireActual<typeof import('../backendReady')>('../backendReady');

describe('backendReady 惰性 IPC 注册', () => {
  beforeEach(() => {
    cleanupElectron();
    jest.resetModules();
  });

  afterEach(() => {
    cleanupElectron();
  });

  it('导入 backendReady 不访问 window.electron、不注册 IPC', () => {
    const probe = installElectronProbe();

    loadBackendReady();

    expect(probe.electronAccessed).not.toHaveBeenCalled();
    expect(probe.once).not.toHaveBeenCalled();
    expect(probe.invokeMessage).not.toHaveBeenCalled();
  });

  it('ensureBackendReady 连续调用两次只注册一次监听与查询', () => {
    const probe = installElectronProbe();
    const backendReady = loadBackendReady();

    backendReady.ensureBackendReady();
    backendReady.ensureBackendReady();

    expect(probe.once).toHaveBeenCalledTimes(1);
    expect(probe.once).toHaveBeenCalledWith(
      'backend:ready',
      expect.any(Function),
    );
    expect(probe.invokeMessage).toHaveBeenCalledTimes(1);
    expect(probe.invokeMessage).toHaveBeenCalledWith('backend:is-ready');
  });

  it('就绪查询返回 true 后标记为已就绪，waitBackendReady 立即完成', async () => {
    const probe = installElectronProbe();
    probe.invokeMessage.mockResolvedValue(true);
    const backendReady = loadBackendReady();

    backendReady.ensureBackendReady();
    // info 等待 invokeMessage 的 then 回调执行
    await Promise.resolve();
    await Promise.resolve();

    expect(backendReady.isBackendReady()).toBe(true);
    await expect(backendReady.waitBackendReady(10)).resolves.toBeUndefined();
  });

  it('push 信号回调可标记后端就绪', () => {
    const probe = installElectronProbe();
    const backendReady = loadBackendReady();

    backendReady.ensureBackendReady();

    const onReady = probe.once.mock.calls[0][1] as () => void;
    onReady();

    expect(backendReady.isBackendReady()).toBe(true);
  });
});
