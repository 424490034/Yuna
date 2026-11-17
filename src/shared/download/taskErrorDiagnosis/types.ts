/**
 * aria2 任务错误诊断类型
 */

/** 下载错误分类 */
export type Aria2TaskErrorCategory =
  | 'network'
  | 'timeout'
  | 'http'
  | 'auth'
  | 'not-found'
  | 'disk'
  | 'resource'
  | 'cancelled'
  | 'unknown';

/** 诊断输入 */
export interface Aria2TaskErrorInput {
  /** aria2 退出码 */
  errorCode?: string | number | null;
  /** aria2 错误文案 */
  errorMessage?: string | null;
}

/** 诊断结果 */
export interface Aria2TaskErrorDiagnosis {
  /** 错误分类 */
  category: Aria2TaskErrorCategory;
  /** 是否值得自动或手动重试 */
  retryable: boolean;
  /** 简短标题 */
  title: string;
  /** 原因说明 */
  reason: string;
  /** 修复建议 */
  suggestion: string;
  /** 脱敏后的技术详情 */
  technicalDetail: string;
  /** 提取到的 HTTP 状态码 */
  httpStatus: number | null;
  /** 解析后的 aria2 退出码 */
  aria2ErrorCode: number | null;
}
