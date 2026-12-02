/**
 * xAI 语音 runner 错误契约
 *
 * 口径：
 * - 参数在本地先校验，非法请求不发起网络调用；
 * - HTTP 与服务端响应异常携带可判定错误码，便于上层给出明确提示。
 */

/** xAI 语音错误码 */
export type XaiVoiceErrorCode =
  | 'unsupported-option'
  | 'invalid-request'
  | 'http-error'
  | 'malformed-response';

/** 携带错误码与 HTTP 状态的语音异常 */
export class XaiVoiceError extends Error {
  /** 错误码 */
  readonly code: XaiVoiceErrorCode;

  /** HTTP 状态（仅请求失败时存在） */
  readonly status?: number;

  constructor(code: XaiVoiceErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'XaiVoiceError';
    this.code = code;
    if (status !== undefined) {
      this.status = status;
    }
  }
}
