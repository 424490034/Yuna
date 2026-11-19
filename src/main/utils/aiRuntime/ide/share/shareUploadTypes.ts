/**
 * 分享上传类型
 *
 * 口径：
 * - 默认只写本地；gist 必须显式开启并读取安全存储中的令牌；
 * - 上传前重新校验密封包校验和，校验失败绝不外发；
 * - 失败只回退本地，不在结果或日志中回显令牌。
 */

/** 上传存储位置 */
export type ShareUploadMethod = 'local' | 'gist';

/** 上传告警码 */
export type ShareUploadWarningCode =
  | 'GIST_NOT_ENABLED'
  | 'GIST_TOKEN_MISSING'
  | 'GIST_NETWORK_FAILED'
  | 'GIST_UPLOAD_REJECTED'
  | 'LOCAL_WRITE_FAILED';

/** 上传告警 */
export interface ShareUploadWarning {
  /** 告警码 */
  code: ShareUploadWarningCode;
  /** 可读说明 */
  message: string;
}

/** 上传入参 */
export interface ShareUploadInput {
  /** 密封包文本 */
  packageText: string;
  /** 上传方式（缺省本地） */
  method?: ShareUploadMethod;
  /** 是否由用户显式开启 gist */
  gistEnabled?: boolean;
  /** 预期校验和（可选，用于调用方二次核对） */
  expectedChecksum?: string;
  /** 最大载荷字节数 */
  maxPayloadBytes?: number;
  /** 加密包口令（加密包上传/校验时必填） */
  passphrase?: string;
}

/** 上传结论 */
export interface ShareUploadResult {
  /** 是否成功得到可访问落点 */
  ok: boolean;
  /** 最终落点方式 */
  method: ShareUploadMethod;
  /** gist 页面地址（仅 gist 成功） */
  url?: string;
  /** 本地文件路径（仅本地落点） */
  path?: string;
  /** 载荷校验和 */
  checksum: string;
  /** 载荷字节数 */
  payloadBytes: number;
  /** 是否由 gist 回退到本地 */
  fallback: boolean;
  /** 告警列表 */
  warnings: ShareUploadWarning[];
  /** 失败原因 */
  error?: string;
  /** 稳定错误码 */
  code?: string;
}

/** 上传依赖 */
export interface ShareUploadDeps {
  /** 写入本地密封包 */
  writeLocal(input: { checksum: string; text: string }): Promise<string>;
  /** 上传 gist（令牌只在内存中使用） */
  uploadGist(input: { token: string; checksum: string; text: string }): Promise<string>;
  /** 读取安全存储中的令牌 */
  readGistToken(): Promise<string | undefined>;
}

/** 分享上传错误码 */
export type ShareUploadErrorCode =
  | 'EMPTY_PACKAGE'
  | 'CHECKSUM_MISMATCH'
  | 'LOCAL_WRITE_FAILED'
  | 'TOKEN_STORAGE_UNAVAILABLE';

/** gist 上传失败类别 */
export type ShareGistFailureKind = 'network' | 'rejected';

/** gist 上传失败（只携带类别与可读消息） */
export class ShareGistUploadError extends Error {
  /** 失败类别 */
  readonly kind: ShareGistFailureKind;

  /**
   * 构造错误
   *
   * @param kind 失败类别
   * @param message 可读消息
   */
  constructor(kind: ShareGistFailureKind, message: string) {
    super(message);
    this.name = 'ShareGistUploadError';
    this.kind = kind;
  }
}

/** 安全令牌存储 */
export interface ShareGistTokenStore {
  /** 读取令牌 */
  read(): Promise<string | undefined>;
  /** 写入令牌（必须加密落盘） */
  write(token: string): Promise<void>;
  /** 清除令牌 */
  clear(): Promise<void>;
}
