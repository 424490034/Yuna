// info Super-agent HTTP 错误构造：按契约错误码映射 404 / 400
// info 响应体 code 必须是契约码（前端按其分类与本地化），故不走通用错误枚举

import { SA_USER_ERRORS, isSaUserErrorMissing, type SaUserErrorCode } from '../../../../../../shared/ide/superagent/codes';

/** 带契约码的 HTTP 错误 */
export interface SuperAgentHttpError extends Error {
  /** 契约错误码（前端按码本地化） */
  code: SaUserErrorCode;
  /** HTTP 状态码 */
  statusCode: number;
}

/**
 * 构造契约错误（missing → 404，refused → 400）。
 * @param code 契约错误码
 * @param detail 附加说明（可选，覆盖模板）
 * @returns 可抛出的错误
 */
export function createSuperAgentError(code: SaUserErrorCode, detail?: string): SuperAgentHttpError {
  const [, template] = SA_USER_ERRORS[code];
  const error = new Error(detail ?? template) as SuperAgentHttpError;
  error.code = code;
  error.statusCode = isSaUserErrorMissing(code) ? 404 : 400;
  return error;
}

/**
 * 构造「记录不存在」错误（404）。
 * @param code 契约错误码（必须是 missing 类）
 * @param detail 附加说明
 * @returns 可抛出的错误
 */
export function createNotFound(code: SaUserErrorCode, detail?: string): SuperAgentHttpError {
  return createSuperAgentError(code, detail);
}
