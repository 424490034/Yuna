/** 本地转写错误码 */
export type LocalSttErrorCode =
  | 'LOCAL_STT_NOT_READY'
  | 'LOCAL_STT_DECODE_FAILED'
  | 'LOCAL_STT_FAILED';

/** 本地转写错误（携带可分类错误码与原始原因） */
export class LocalSttError extends Error {
  /** 错误码 */
  readonly code: LocalSttErrorCode;

  constructor(code: LocalSttErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = 'LocalSttError';
    this.code = code;
    this.cause = cause;
  }
}

/** 错误信息归一化 */
export function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
