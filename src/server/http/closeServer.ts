/** 可关闭的服务端结构，兼容 http 与 https 服务 */
export interface ClosableServer {
  /** 是否正在监听 */
  readonly listening: boolean;
  /**
   * 停止接收新连接
   * @param callback 关闭回调
   */
  close(callback: (error?: Error) => void): unknown;
  /** 强制断开全部存活连接 */
  closeAllConnections?(): void;
}

/**
 * 关闭 HTTP 服务并强制断开存活连接，避免长连接阻塞退出
 * @param server 服务实例
 * @returns 关闭完成 Promise
 */
export const closeServer = (server: ClosableServer): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    if (!server.listening) {
      server.closeAllConnections?.();
      resolve();
      return;
    }
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
    server.closeAllConnections?.();
  });
