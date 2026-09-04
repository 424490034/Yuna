/**
 * 平台终端内核桥（Electron IPC 私有 PTY）
 * Electron IDE 窗口内将 asyncShell 的 term:* 会话委托给平台终端主进程内核：
 * terminal-create → terminal-accept/write/resize/close-{pid}（与 components/Terminal 的 TerminalCard 同一链路）
 * 浏览器 mock 模式无 window.electron，本桥不可用（调用方降级为空会话）
 */

/** 平台 Electron IPC 渲染端最小接口（与 preload 暴露的 window.electron.ipcRenderer 对齐） */
type PlatformIpcLike = {
  invokeMessage(channel: string, args?: unknown[]): Promise<unknown>;
  sendMessage(channel: string, args?: unknown[]): void;
  on(channel: string, listener: (data: unknown) => void): unknown;
  off(channel: string, listener: (data: unknown) => void): void;
};

/** 读取平台 Electron IPC（浏览器 mock 模式返回 null） */
export const getPlatformIpc = (): PlatformIpcLike | null => {
  if (typeof window === 'undefined') {
    return null;
  }
  return (
    (window as unknown as { electron?: { ipcRenderer?: PlatformIpcLike } })
      .electron?.ipcRenderer ?? null
  );
};

/** 平台终端会话绑定（accept/exit 监听与卸载器） */
export type PlatformTerminalBinding = {
  pid: number;
  /** 卸载 accept/exit 监听（会话销毁时调用） */
  dispose: () => void;
};

/**
 * 创建平台 PTY 会话并绑定数据/退出转发
 * @param cwd 工作目录
 * @param onData 输出回调（仅转发字符串数据）
 * @param onExit 退出回调（exitCode）
 */
export const createPlatformTerminal = async (
  cwd: string | undefined,
  onData: (data: string) => void,
  onExit: (exitCode: unknown) => void,
): Promise<PlatformTerminalBinding | null> => {
  const ipc = getPlatformIpc();
  if (!ipc) {
    return null;
  }
  // info 主进程 IpcMainKey.TerminalCreate：入参 [工作目录, 附加环境变量]，返回 pid
  const pid = (await ipc.invokeMessage('terminal-create', [cwd])) as unknown as number;
  if (!pid) {
    return null;
  }
  const acceptListener = (data: unknown) => {
    if (typeof data === 'string' && data) {
      onData(data);
    }
  };
  const exitListener = (payload: unknown) => {
    const code =
      (payload as { exitCode?: unknown } | null)?.exitCode ?? null;
    onExit(code);
  };
  ipc.on(`terminal-accept-${pid}`, acceptListener);
  ipc.on(`terminal-exit${pid}`, exitListener);
  return {
    pid,
    dispose: () => {
      ipc.off(`terminal-accept-${pid}`, acceptListener);
      ipc.off(`terminal-exit${pid}`, exitListener);
    },
  };
};

/** 写入平台 PTY 会话 */
export const writePlatformTerminal = (pid: number, data: string): void => {
  getPlatformIpc()?.sendMessage(`terminal-write-${pid}`, [data]);
};

/** 调整平台 PTY 会话尺寸 */
export const resizePlatformTerminal = (
  pid: number,
  cols: number,
  rows: number,
): void => {
  getPlatformIpc()?.sendMessage(`terminal-resize-${pid}`, [cols, rows]);
};

/** 关闭平台 PTY 会话 */
export const closePlatformTerminal = (pid: number): void => {
  getPlatformIpc()?.sendMessage(`terminal-close-${pid}`);
};
