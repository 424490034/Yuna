/** 会话创建请求 */
export type RemoteTerminalCreateBody = {
  cwd?: string;
  cols: number;
  rows: number;
};

/** 会话创建响应 */
export type RemoteTerminalCreateResponse = {
  sessionId: string;
};

/** 会话附着/分离请求 */
export type RemoteTerminalAttachBody = {
  sessionId: string;
};

/** 会话写入请求 */
export type RemoteTerminalWriteBody = {
  sessionId: string;
  data: string;
};

/** 会话尺寸调整请求 */
export type RemoteTerminalResizeBody = {
  sessionId: string;
  cols: number;
  rows: number;
};

/** 统一错误响应 */
export type RemoteTerminalErrorResponse = {
  code:
    | 'DISABLED'
    | 'IP_NOT_ALLOWED'
    | 'TOKEN_REQUIRED'
    | 'TOKEN_INVALID'
    | 'TOKEN_EXPIRED'
    | 'TOKEN_STALE'
    | 'SESSION_NOT_FOUND';
  message: string;
};
