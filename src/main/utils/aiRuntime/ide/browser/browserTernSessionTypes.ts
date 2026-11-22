// info Tern 会话公共类型：状态快照、错误码、构造参数与错误判定
// info 只声明会话契约，不建立连接、不伪造目标

import { type TernTarget } from './browserTernCore';
import { TernOperationError, type TernOperations } from './browserTernOperationsCore';
import { type TernWireClient } from './browserTernWireCore';

/** 会话错误码 */
export type TernSessionErrorCode =
  | 'not-connected'
  | 'no-selection'
  | 'stale-target'
  | 'target-not-found'
  | 'target-invalid'
  | 'operation-failed';

/** Tern 会话错误 */
export class TernSessionError extends Error {
  /** 错误码 */
  readonly code: TernSessionErrorCode;
  /** 关联目标编号 */
  readonly target?: string;

  constructor(code: TernSessionErrorCode, message: string, target?: string) {
    super(message);
    this.name = 'TernSessionError';
    this.code = code;
    if (target !== undefined) this.target = target;
  }
}

/** 会话状态 */
export type TernSessionState = 'idle' | 'ready' | 'stale';

/** 会话快照 */
export interface TernSessionSnapshot {
  /** 当前状态 */
  state: TernSessionState;
  /** 已选目标编号 */
  selectedTarget?: string;
  /** 最近一次真实目标列表 */
  targets: TernTarget[];
  /** 累计重连次数 */
  reconnects: number;
  /** 过期原因 */
  staleReason?: string;
}

/** 会话构造参数 */
export interface TernSessionOptions {
  /** 线路客户端 */
  client: TernWireClient;
  /** 可选目标操作客户端，缺省按客户端创建 */
  operations?: TernOperations;
  /** 默认请求超时（毫秒） */
  requestTimeoutMs?: number;
}

/** 判断是否连接关闭错误 */
export function isClosedError(error: unknown): boolean {
  return error instanceof TernOperationError && error.kind === 'closed';
}

/** 提取错误消息 */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 判断远端错误是否表示目标失效 */
export function isStaleRemoteMessage(message: string): boolean {
  return /unknown target|not found|no such target|closed|detached/i.test(message);
}

/** 校验查询文本非空 */
export function requireQuery(query: string): string {
  /** 去空白后的查询 */
  const token = query.trim();
  if (token === '') {
    throw new TernSessionError('target-invalid', '目标查询不能为空');
  }
  return token;
}
