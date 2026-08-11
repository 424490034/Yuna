import type { Socket } from 'socket.io';
import { isAccessEnabled, isIpAllowed } from './accessConfig';
import { validateWsToken } from './wsTokenManager';

/** 安全校验结果类型 */
export type RemoteTerminalAccessCheck =
  | { allowed: true }
  | { allowed: false; code: 'DISABLED' | 'IP_NOT_ALLOWED' | 'TOKEN_INVALID' | 'TOKEN_STALE' };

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
  // WS token 校验（握手 query 携带）
  const wsToken = socket.handshake.query.wsToken as string | undefined;
  const result = validateWsToken(wsToken);
  if (!result.valid) {
    return { allowed: false, code: 'TOKEN_INVALID' };
  }
  return { allowed: true };
};
