import type { BridgeTaskType } from './types';

/** MDXP 任务状态 */
export type MdxpTaskStatus =
  | 'queued'
  | 'fetching_metadata'
  | 'downloading'
  | 'paused'
  | 'seeding'
  | 'finalizing'
  | 'completed'
  | 'error';

/** MDXP 进度阶段 */
export type MdxpProgressPhase = 'queued' | 'downloading' | 'muxing' | 'finalizing';

/** MDXP 引擎状态 */
export type MdxpEngineState =
  | 'stopped'
  | 'starting'
  | 'ready'
  | 'restarting'
  | 'failed';

/** MDXP 引擎信息 */
export interface MdxpEngineStatus {
  /** 引擎状态 */
  state: MdxpEngineState;
  /** 引擎版本 */
  version: string | null;
  /** 引擎错误 */
  error: string | null;
}

/** MDXP 任务 DTO */
export interface MdxpTask {
  /** 任务标识 */
  id: string;
  /** 任务类型 */
  type: BridgeTaskType;
  /** 任务名称 */
  name: string;
  /** 任务状态 */
  status: MdxpTaskStatus;
  /** 进度 0..1 */
  progress: number | null;
  /** 已下载字节 */
  bytesDone: number;
  /** 总字节 */
  bytesTotal: number;
  /** 下载速度 */
  speedBps: number;
  /** 预计剩余秒数 */
  etaSec: number | null;
  /** 保存目录 */
  saveDir: string;
  /** 错误信息 */
  error: string | null;
  /** 错误码 */
  errorCode: string | null;
  /** 创建时间 */
  createdAt: number;
  /** 完成时间 */
  finishedAt: number;
  /** 完成路径 */
  finalPath: string | null;
  /** BT 信息哈希 */
  infoHash: string | null;
}

/** JSON-RPC 请求 */
export interface MdxpRequest {
  /** 协议版本 */
  jsonrpc: '2.0';
  /** 请求标识 */
  id?: string | number | null;
  /** 方法名 */
  method: string;
  /** 参数 */
  params?: unknown;
}

/** JSON-RPC 错误数据 */
export interface MdxpErrorData {
  /** 应用错误码 */
  appCode?: string;
  /** 是否可重试 */
  retryable?: boolean;
  /** 附带上下文 */
  context?: Record<string, unknown>;
}

/** MDXP 业务错误 */
export class MdxpError extends Error {
  /** JSON-RPC 错误码 */
  readonly code: number;
  /** HTTP 状态码 */
  readonly httpStatus: number;
  /** 错误数据 */
  readonly data?: MdxpErrorData;

  constructor(
    code: number,
    message: string,
    httpStatus = 500,
    data?: MdxpErrorData,
  ) {
    super(message);
    this.name = 'MdxpError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.data = data;
  }
}
