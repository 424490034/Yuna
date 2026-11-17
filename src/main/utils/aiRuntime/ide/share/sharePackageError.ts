/**
 * 分享包错误
 *
 * 口径：所有导入失败都带稳定错误码与可读中文消息，调用方可直接展示。
 */

/** 分享包错误码 */
export type SharePackageErrorCode =
  | 'EMPTY_PACKAGE'
  | 'MALFORMED_PACKAGE'
  | 'MALFORMED_HEADER'
  | 'UNSUPPORTED_VERSION'
  | 'MALFORMED_CHECKSUM'
  | 'INVALID_ENCODING'
  | 'CHECKSUM_MISMATCH'
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_PAYLOAD'
  | 'MISSING_PASSPHRASE'
  | 'DECRYPT_FAILED';

/** 分享包错误 */
export class SharePackageError extends Error {
  /** 稳定错误码 */
  readonly code: SharePackageErrorCode;

  /** 附加细节（可选） */
  readonly detail?: string;

  /**
   * 构造错误
   *
   * @param code 错误码
   * @param message 可读消息
   * @param detail 附加细节
   */
  constructor(code: SharePackageErrorCode, message: string, detail?: string) {
    super(message);
    this.name = 'SharePackageError';
    this.code = code;
    this.detail = detail;
  }
}
