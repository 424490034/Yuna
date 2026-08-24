import { createError } from '../../ai/errors/errors';

export function fieldVerify<T>(
  verifyT: { parse: (data: T) => void },
  verifyData: T
): T {
  try {
    return verifyT.parse(verifyData) as T;
  } catch (e) {
    // info 参数校验失败：抛结构化错误（400），避免退化为 500 服务异常
    const message =
      (e as { issues?: Array<{ path: (string | number)[]; message: string }> })
        ?.issues?.[0]
        ? `${(e as { issues: Array<{ path: (string | number)[]; message: string }> }).issues[0].path.join('.')}: ${(e as { issues: Array<{ path: (string | number)[]; message: string }> }).issues[0].message}`
        : '参数校验错误';
    throw createError('INVALID_INPUT', message, { statusCode: 400 });
  }
}
