/** Yuna MDXP 自有协议版本 */
export const MDXP_PROTOCOL_VERSION = '1.0';

/** 支持的固定方法名 */
export const MDXP_METHODS = {
  /** 初始化 */
  initialize: 'yuna/initialize',
  /** 存活检测 */
  ping: 'system/ping',
  /** 任务列表 */
  taskList: 'task/list',
  /** 任务详情 */
  taskGet: 'task/get',
  /** 暂停任务 */
  taskPause: 'task/pause',
  /** 恢复任务 */
  taskResume: 'task/resume',
  /** 移除任务 */
  taskRemove: 'task/remove',
  /** 全局统计 */
  statsGet: 'stats/get',
  /** 引擎状态 */
  engineStatus: 'engine/status',
  /** 添加任务 */
  downloadAdd: 'download/add',
} as const;

/** 通知名称 */
export const MDXP_NOTIFICATIONS = {
  /** 任务进度 */
  taskProgress: '$/task/progress',
  /** 任务完成 */
  taskCompleted: '$/task/completed',
  /** 任务错误 */
  taskError: '$/task/error',
  /** 全局统计 */
  stats: '$/stats',
} as const;

/** 错误码 */
export const MDXP_ERRORS = {
  /** 解析失败 */
  parse: -32700,
  /** 非法请求 */
  invalidRequest: -32600,
  /** 方法不存在 */
  methodNotFound: -32601,
  /** 参数非法 */
  invalidParams: -32602,
  /** 内部错误 */
  internal: -32603,
  /** 资源不可用 */
  resourceUnavailable: -32002,
  /** 权限拒绝 */
  permissionDenied: -32003,
  /** 限流 */
  rateLimited: -32004,
  /** 能力不支持 */
  capabilityNotSupported: -32005,
} as const;
