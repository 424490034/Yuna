/**
 * 信号退出处理器
 * 处理 SIGINT/SIGTERM 信号，实现优雅退出
 */

export interface SignalQuitHandlerHooks {
  logInfo: (message: string) => void;
  requestQuit: () => void;
}

/**
 * 创建信号退出处理器
 * 返回一个处理信号的函数，用于注册到 process 信号监听器
 */
export function createSignalQuitHandler(hooks: SignalQuitHandlerHooks): (signal: NodeJS.Signals) => void {
  return (signal: NodeJS.Signals) => {
    hooks.logInfo(`收到 ${signal} 信号，请求应用退出`);
    hooks.requestQuit();
  };
}
