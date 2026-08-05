import { LogicFuncProps } from '../../router';
import { findBindByToken } from './totpManager';
import { createSession } from './sessionManager';

/** 外部验证请求类型 */
export type ValidateTotpRequest = {
  token: string;
};

/** 外部验证响应类型 */
export type ValidateTotpResponse = {
  success: boolean;
  expiresAt: number;
  bindLabel: string;
};

type ValidateTotpProps = LogicFuncProps<ValidateTotpRequest, ValidateTotpResponse>;

/** 外部访问验证 TOTP 码 - 遍历所有 active 绑定，匹配任一即颁发 Cookie */
export default async function ({
  requestBody: { body },
  responseBody,
}: ValidateTotpProps): Promise<ValidateTotpResponse> {
  const token = body?.token?.trim();

  if (!token) {
    const error = new Error('验证码不能为空') as Error & { statusCode?: number; code?: string };
    error.code = 'TOTP_REQUIRED';
    error.statusCode = 400;
    throw error;
  }

  const bind = findBindByToken(token);
  if (!bind) {
    const error = new Error('验证码无效') as Error & { statusCode?: number; code?: string };
    error.code = 'TOTP_INVALID';
    error.statusCode = 401;
    throw error;
  }

  // 创建 Session，关联到绑定
  const session = createSession(bind.id);

  // 设置 httpOnly Cookie
  responseBody.cookie('totp_session', session.token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 6 * 60 * 60 * 1000,
  });

  return {
    success: true,
    expiresAt: session.expiresAt,
    bindLabel: bind.label,
  };
}
