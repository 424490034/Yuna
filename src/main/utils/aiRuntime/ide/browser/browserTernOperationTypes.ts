// info Tern 目标操作公共类型：错误类别、块/状态结构、点击坐标与线路传输契约
// info 只声明操作契约，不建立连接、不伪造目标

import type { TernWireRequestOptions } from './browserTernWireTypes';

/** 默认目标操作超时（毫秒） */
export const DEFAULT_TERN_OPERATION_TIMEOUT_MS = 30_000;

/** 目标操作错误类别 */
export type TernOperationErrorKind =
  | 'invalid'
  | 'remote'
  | 'timeout'
  | 'closed'
  | 'protocol'
  | 'stale';

/** 目标操作错误 */
export class TernOperationError extends Error {
  /** 错误类别 */
  readonly kind: TernOperationErrorKind;
  /** 关联目标编号 */
  readonly target?: string;

  constructor(kind: TernOperationErrorKind, message: string, target?: string) {
    super(message);
    this.name = 'TernOperationError';
    this.kind = kind;
    if (target !== undefined) this.target = target;
  }
}

/** 单次操作参数 */
export interface TernOperationOptions {
  /** 覆盖本次请求超时（毫秒） */
  timeoutMs?: number;
}

/** 目标块信息 */
export interface TernBlock {
  /** 块标识 */
  id: string;
  /** 所属目标编号 */
  target: string;
  /** 块标题 */
  title: string;
  /** 块地址 */
  url: string;
  /** 是否可见 */
  visible?: boolean;
}

/** 面板状态 */
export interface TernStatus {
  /** 面板是否就绪 */
  ready: boolean;
  /** 面板编号 */
  pane?: number;
  /** 面板版本 */
  version?: string;
  /** 目标数量 */
  targetCount?: number;
}

/** 点击坐标 */
export interface TernClickPoint {
  /** 横向坐标 */
  x: number;
  /** 纵向坐标 */
  y: number;
}

/** 线路传输契约，TernWireClient 结构化满足 */
export interface TernOperationTransport {
  /** 发送请求并等待响应 */
  request(body: Record<string, unknown>, options?: TernWireRequestOptions): Promise<unknown>;
  /** 关闭底层连接 */
  close(): void;
}

/** 目标操作客户端构造参数 */
export interface TernOperationsOptions {
  /** 底层线路传输 */
  transport: TernOperationTransport;
  /** 默认请求超时（毫秒） */
  requestTimeoutMs?: number;
}
