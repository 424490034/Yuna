/**
 * dshRemoteError — 官方 RemoteError 的宿主等价实现（渲染层）。
 *
 * 官方 gateway client 语义：远端失败以 `{ok:false, error: RemoteError}` 返回，错误经
 * 线缆重建为真实 Error 实例（保留 `code`/`details`/`isDSHRemoteError`），消费面用
 * `error instanceof Error` 与 `error.code` 判定（重连分类、面板错误文案）。
 *
 * 宿主实现：
 *   - RemoteError 类与官方字段面一致（name='RemoteError'）
 *   - normalizeDshRemoteError 把线上形态（普通对象）重建为实例
 *   - remoteEnvelopeError 把 RPC 应答错误字段统一为 Error 实例
 */

/** 官方 RemoteError 等价类 */
export class DshRemoteError extends Error {
  /** 机器可读错误码（官方判别依据） */
  readonly code: string;

  /** 错误附加信息 */
  readonly details: unknown;

  /** 官方判别标记（跨实现识别） */
  readonly isDSHRemoteError = true;

  /**
   * @param code 机器可读错误码
   * @param message 人类可读文案
   * @param details 附加信息
   */
  constructor(code: string, message?: string, details?: unknown) {
    super(message ?? code);
    this.name = 'RemoteError';
    this.code = code;
    this.details = details;
  }
}

/**
 * 判断值是否已是官方形态的远端错误
 *
 * @param value 候选值
 * @returns 是否远端错误
 */
export function isDshRemoteError(value: unknown): value is Error & { code: string } {
  return (
    value instanceof Error
    && typeof (value as { code?: unknown }).code === 'string'
    && (value as { isDSHRemoteError?: unknown }).isDSHRemoteError === true
  );
}

/**
 * 把线上错误形态归一为 Error 实例（已是实例时原样返回）
 *
 * @param value 线上错误（通常为 {code, message, details}）
 * @param fallbackCode 无错误码时的兜底码
 * @returns Error 实例
 */
export function normalizeDshRemoteError(
  value: unknown,
  fallbackCode = 'gateway/internal',
): Error {
  if (value instanceof Error) {
    return value;
  }
  if (value && typeof value === 'object') {
    const record = value as { code?: unknown; message?: unknown; details?: unknown };
    const code = typeof record.code === 'string' && record.code ? record.code : fallbackCode;
    const message = typeof record.message === 'string' && record.message ? record.message : code;
    return new DshRemoteError(code, message, record.details);
  }
  const text = value === undefined || value === null ? fallbackCode : String(value);
  return new DshRemoteError(fallbackCode, text);
}

/**
 * 构造失败应答（官方 RemoteResult 失败分支）
 *
 * @param value 线上错误或错误码
 * @param message 错误码形态时的文案
 * @returns {ok:false, error} 应答
 */
export function dshRemoteFailure(
  value: unknown,
  message?: string,
): { ok: false; error: Error } {
  if (typeof value === 'string') {
    return { ok: false, error: new DshRemoteError(value, message ?? value) };
  }
  return { ok: false, error: normalizeDshRemoteError(value) };
}

/**
 * 构造成功应答（官方 RemoteResult 成功分支）
 *
 * @param value 返回值
 * @returns {ok:true, value} 应答
 */
export function dshRemoteSuccess(value: unknown): { ok: true; value: unknown } {
  return { ok: true, value: value ?? null };
}

/**
 * 从远端错误中读取错误码（供重连分类等消费面使用）
 *
 * @param error 任意错误
 * @returns 错误码；不可识别时 undefined
 */
export function dshRemoteErrorCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string') {
    return (error as { code: string }).code;
  }
  return undefined;
}
