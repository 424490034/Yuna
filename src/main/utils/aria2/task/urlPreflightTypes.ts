/** 预检状态 */
export type UrlPreflightStatus = 'ok' | 'unknown' | 'blocked';

/** 预检实际使用的请求方式 */
export type UrlPreflightMethod = 'head' | 'range' | 'none';

/** 目标目录同名文件冲突 */
export interface UrlPreflightConflict {
  /** 已存在的文件路径 */
  existingPath: string;
  /** 自动改名后的候选文件名 */
  suggestedFilename: string;
}

/** 地址探测结果 */
export interface UrlProbeResult {
  /** 探测状态 */
  status: UrlPreflightStatus;
  /** 实际请求方式 */
  method: UrlPreflightMethod;
  /** 重定向后的最终地址 */
  finalUrl: string;
  /** 内容长度 */
  contentLength?: number;
  /** 内容类型 */
  contentType?: string;
  /** 来源文件名 */
  sourceFilename?: string;
  /** 错误码 */
  errorCode?: string;
  /** 错误说明 */
  errorMessage?: string;
}

/** 直链预检结果 */
export interface UrlPreflightResult extends UrlProbeResult {
  /** 原始地址 */
  url: string;
  /** 最终文件名 */
  finalFilename: string;
  /** 同名文件冲突 */
  conflict: UrlPreflightConflict | null;
}

/** 预检业务错误 */
export class UrlPreflightError extends Error {
  /** 错误码 */
  readonly code: string;
  /** 是否为安全策略拦截 */
  readonly blocked: boolean;

  /**
   * 创建预检错误
   * @param code 错误码
   * @param message 错误说明
   * @param blocked 是否安全拦截
   */
  constructor(code: string, message: string, blocked = false) {
    super(message);
    this.name = 'UrlPreflightError';
    this.code = code;
    this.blocked = blocked;
  }
}
