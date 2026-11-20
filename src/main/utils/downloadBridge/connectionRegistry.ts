import type { WebSocket } from 'ws';
import { WS_CLOSE_CODES } from './wsSecureFrames';

/**
 * WebSocket 连接注册表
 * 记录每个可信客户端当前的实时连接
 */
export class BridgeConnectionRegistry {
  private readonly connections = new Map<string, Set<WebSocket>>();

  /**
   * 注册连接，并关闭同一客户端的旧连接
   * @param clientId 客户端标识
   * @param socket 新连接
   */
  add(clientId: string, socket: WebSocket): void {
    const existing = this.connections.get(clientId) ?? new Set<WebSocket>();
    existing.forEach((item) => {
      if (item !== socket && item.readyState === item.OPEN) {
        item.close(4004, 'replaced');
      }
    });
    existing.add(socket);
    this.connections.set(clientId, existing);
  }

  /**
   * 移除连接
   * @param clientId 客户端标识
   * @param socket 连接
   */
  remove(clientId: string, socket: WebSocket): void {
    const set = this.connections.get(clientId);
    if (!set) {
      return;
    }
    set.delete(socket);
    if (set.size === 0) {
      this.connections.delete(clientId);
    }
  }

  /**
   * 关闭指定客户端的全部连接
   * @param clientId 客户端标识
   */
  closeClient(clientId: string): void {
    const set = this.connections.get(clientId);
    if (!set) {
      return;
    }
    set.forEach((socket) => {
      if (socket.readyState === socket.OPEN) {
        socket.close(
          WS_CLOSE_CODES.clientRevoked.code,
          WS_CLOSE_CODES.clientRevoked.reason,
        );
      }
    });
    this.connections.delete(clientId);
  }

  /**
   * 向所有已认证连接广播消息
   * @param message 消息体
   * @returns 实际发送的连接数
   */
  sendToAll(message: Record<string, unknown>): number {
    let sent = 0;
    const payload = JSON.stringify(message);
    this.connections.forEach((set) =>
      set.forEach((socket) => {
        if (socket.readyState === socket.OPEN) {
          socket.send(payload);
          sent += 1;
        }
      }),
    );
    return sent;
  }

  /**
   * 获取已连接客户端标识
   * @returns 标识集合
   */
  connectedIds(): Set<string> {
    return new Set(this.connections.keys());
  }

  /**
   * 获取连接数
   * @returns 连接数
   */
  size(): number {
    return this.connections.size;
  }

  /**
   * 关闭全部连接
   */
  closeAll(): void {
    this.connections.forEach((set) =>
      set.forEach((socket) => socket.close(4000, 'shutdown')),
    );
    this.connections.clear();
  }
}
