// info 前后端同步协议类型定义
// info 统一前端与后端之间的数据格式、错误码、操作状态

// info API 统一响应格式
export interface ApiResponse<T = unknown> {
  // info 请求是否成功
  success: boolean;
  // info 成功时的响应数据
  data?: T;
  // info 失败时的错误信息
  error?: ApiError;
}

// info API 错误信息
export interface ApiError {
  // info 错误码（用于前端统一处理）
  code: SyncErrorCode;
  // info 用户可读的错误消息
  message: string;
  // info 错误详情（可选，用于调试）
  details?: unknown;
}

// info 同步操作错误码枚举
export enum SyncErrorCode {
  // info 通用错误
  INTERNAL_ERROR = 'INTERNAL_ERROR',
  // info 请求参数校验失败
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  // info 资源不存在
  NOT_FOUND = 'NOT_FOUND',
  // info 资源冲突（如并发编辑冲突）
  CONFLICT = 'CONFLICT',
  // info 存储空间不足
  STORAGE_FULL = 'STORAGE_FULL',
  // info 数据已过期
  EXPIRED = 'EXPIRED',
  // info 网络请求超时
  TIMEOUT = 'TIMEOUT',
  // info 事务回滚失败
  TRANSACTION_ROLLBACK = 'TRANSACTION_ROLLBACK',
  // info 权限不足
  FORBIDDEN = 'FORBIDDEN',
  // info 请求过于频繁
  RATE_LIMITED = 'RATE_LIMITED',
}

// info 同步操作状态
export enum SyncOperationState {
  // info 空闲状态
  IDLE = 'idle',
  // info 加载中
  LOADING = 'loading',
  // info 操作成功
  SUCCESS = 'success',
  // info 操作失败
  ERROR = 'error',
}

// info 同步操作结果
export interface SyncOperationResult<T = void> {
  // info 操作状态
  state: SyncOperationState;
  // info 成功时的数据
  data?: T;
  // info 失败时的错误
  error?: ApiError;
  // info 操作耗时（毫秒）
  duration?: number;
}

// info 双向同步状态
export interface BidirectionalSyncState<T> {
  // info 本地数据是否与远程同步
  isSynced: boolean;
  // info 是否有未同步的本地修改
  isDirty: boolean;
  // info 是否有冲突
  hasConflict: boolean;
  // info 冲突时的本地数据
  localValue?: T;
  // info 冲突时的远程数据
  remoteValue?: T;
  // info 上次同步时间
  lastSyncTime?: number;
  // info 同步操作状态
  operationState: SyncOperationState;
  // info 同步错误
  error?: ApiError;
}

// info 数据校验结果
export interface ValidationResult<T = unknown> {
  // info 校验是否通过
  valid: boolean;
  // info 校验通过后的数据
  data?: T;
  // info 校验失败时的错误列表
  errors?: ValidationError[];
}

// info 校验错误
export interface ValidationError {
  // info 错误字段路径
  field: string;
  // info 错误描述
  message: string;
}

// info 双向同步 Hook 配置选项
export interface BidirectionalSyncOptions<T> {
  // info 从远程加载数据
  loadRemote: (key: string) => Promise<T | null>;
  // info 保存数据到远程
  saveRemote: (key: string, value: T) => Promise<void>;
  // info 防抖间隔（毫秒），默认 500
  debounceMs?: number;
  // info 自定义比较函数（用于脏检测）
  compare?: (a: T, b: T) => boolean;
  // info 冲突解决回调
  onConflict?: (local: T, remote: T) => T;
}

// info 同步操作 Hook 配置
export interface SyncOperationOptions {
  // info 操作成功时的提示消息
  successMessage?: string;
  // info 操作失败时的提示消息前缀
  errorMessagePrefix?: string;
  // info 是否静默操作（不显示 toast）
  silent?: boolean;
  // info 操作超时时间（毫秒）
  timeoutMs?: number;
}

// info 请求追踪 ID
export type RequestId = string;

// info 请求上下文（用于追踪）
export interface RequestContext {
  // info 请求唯一标识
  requestId: RequestId;
  // info 请求开始时间戳
  startTime: number;
  // info 请求来源
  source?: string;
}