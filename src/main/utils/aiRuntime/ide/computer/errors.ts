// info 电脑控制后端错误：统一错误码与可操作提示，禁止静默降级为成功

/** 错误码 */
export type DesktopErrorCode =
  | 'UNSUPPORTED_PLATFORM'
  | 'PROBE_FAILED'
  | 'PERMISSION_DENIED'
  | 'SCREEN_LOCKED'
  | 'SECURE_DESKTOP'
  | 'HEADLESS_REFUSED'
  | 'DISPLAY_NOT_FOUND'
  | 'WINDOW_NOT_FOUND'
  | 'CAPTURE_FAILED'
  | 'AX_UNAVAILABLE'
  | 'AX_REF_EXPIRED'
  | 'AX_REF_WINDOW_MISMATCH'
  | 'INVALID_ARGUMENT'
  | 'READ_ONLY'
  | 'UNATTENDED_SESSION'
  | 'SCREEN_STATE_UNKNOWN'
  | 'ESCAPE_STOPPED'
  | 'CANCELLED'
  | 'WORKER_EXITED'
  | 'INPUT_FAILED';

/** 带错误码与提示的桌面错误 */
export class DesktopError extends Error {
  /** 稳定错误码，供调用方分支处理 */
  readonly code: DesktopErrorCode;

  /** 可操作提示，面向用户说明如何授权或恢复 */
  readonly hint: string | undefined;

  constructor(code: DesktopErrorCode, message: string, hint?: string) {
    super(message);
    this.name = 'DesktopError';
    this.code = code;
    this.hint = hint;
  }
}

/** 判断是否为桌面错误 */
export function isDesktopError(value: unknown): value is DesktopError {
  return value instanceof DesktopError;
}

/** 将未知异常统一转为桌面错误 */
export function toDesktopError(
  error: unknown,
  code: DesktopErrorCode,
  hint?: string,
): DesktopError {
  if (isDesktopError(error)) {
    return error;
  }
  const message = error instanceof Error ? error.message : String(error);
  return new DesktopError(code, message, hint);
}
