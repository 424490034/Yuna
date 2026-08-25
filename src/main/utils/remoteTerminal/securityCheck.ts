import type { Socket } from 'socket.io';
import { isAccessEnabled, isIpAllowed } from './accessConfig';
import { validateWsToken } from './wsTokenManager';

/** 安全校验结果类型 */
export type RemoteTerminalAccessCheck =
  | { allowed: true }
  | {
      allowed: false;
      code:
        | 'DISABLED'
        | 'IP_NOT_ALLOWED'
        | 'TOKEN_REQUIRED'
        | 'TOKEN_INVALID'
        | 'TOKEN_EXPIRED'
        | 'TOKEN_STALE';
    };

/** 按 socket.id 记录连接时按会话补发 / 客户端刷新绑定的 WS token（避免旧 token 漂移导致 TOKEN_INVALID） */
const socketWsTokens = new Map<string, string>();

/** 绑定 socket 的 WS token */
export const bindSocketWsToken = (socketId: string, wsToken: string): void => {
  socketWsTokens.set(socketId, wsToken);
};

/** 获取 socket 当前绑定的 WS token */
export const getBoundWsToken = (socketId: string): string | undefined => {
  return socketWsTokens.get(socketId);
};

/** 解绑 socket 的 WS token（断开时清理） */
export const unbindSocketWsToken = (socketId: string): void => {
  socketWsTokens.delete(socketId);
};

/** 统一安全校验：开关 + IP 白名单 + WS token */
export const checkRemoteTerminalAccess = (socket: Socket): RemoteTerminalAccessCheck => {
  // 开关未开启直接拒绝
  if (!isAccessEnabled()) {
    return { allowed: false, code: 'DISABLED' };
  }
  // IP 白名单过滤（空白名单放行所有）
  if (!isIpAllowed(socket.handshake.address)) {
    return { allowed: false, code: 'IP_NOT_ALLOWED' };
  }
  // 优先使用连接时按会话补发 / 客户端刷新绑定的 token，回退到握手 query
  const wsToken =
    getBoundWsToken(socket.id) ?? (socket.handshake.query.wsToken as string | undefined);
  const result = validateWsToken(wsToken);
  if (!result.valid) {
    return { allowed: false, code: result.code };
  }
  return { allowed: true };
};
