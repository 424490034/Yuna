// info Tern 线路公共类型：错误类别、客户端参数、帧上限与挂起请求记录
// info 只声明协议契约，不发起连接、不伪造成功

/** 默认连接超时（毫秒） */
export const DEFAULT_TERN_CONNECT_TIMEOUT_MS = 10_000;
/** 默认单请求超时（毫秒） */
export const DEFAULT_TERN_REQUEST_TIMEOUT_MS = 30_000;
/** 默认单帧最大字节数 */
export const DEFAULT_TERN_MAX_FRAME_BYTES = 16 * 1024 * 1024;

/** 线路错误类别 */
export type TernWireErrorKind =
  | 'connect'
  | 'closed'
  | 'timeout'
  | 'protocol'
  | 'invalid'
  | 'remote';

/** 线路错误，携带可判别的错误类别 */
export class TernWireError extends Error {
  /** 错误类别 */
  readonly kind: TernWireErrorKind;

  constructor(kind: TernWireErrorKind, message: string) {
    super(message);
    this.name = 'TernWireError';
    this.kind = kind;
  }
}

/** 线路客户端构造参数 */
export interface TernWireClientOptions {
  /** Unix 域套接字或 Windows 命名管道路径 */
  socketPath: string;
  /** 连接超时（毫秒） */
  connectTimeoutMs?: number;
  /** 单请求默认超时（毫秒） */
  requestTimeoutMs?: number;
  /** 单帧最大字节数 */
  maxFrameBytes?: number;
}

/** 单次请求参数 */
export interface TernWireRequestOptions {
  /** 覆盖本次请求超时（毫秒） */
  timeoutMs?: number;
}

/** 挂起请求记录 */
export interface TernWirePendingRequest {
  /** 成功回调 */
  resolve(value: unknown): void;
  /** 失败回调 */
  reject(reason: unknown): void;
  /** 超时定时器 */
  timer: NodeJS.Timeout;
}

/** 从任意错误中提取消息文本 */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
