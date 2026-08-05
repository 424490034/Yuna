import { LogicFuncProps } from '../../router';
import { verifyBind as verifyBindCore } from './totpManager';

/** 验证绑定请求类型 */
export type VerifyTotpBindRequest = {
  bindId: string;
  token: string;
};

/** 验证绑定响应类型 */
export type VerifyTotpBindResponse = {
  success: boolean;
};

type VerifyTotpBindProps = LogicFuncProps<VerifyTotpBindRequest, VerifyTotpBindResponse>;

/** 验证绑定码 - 确认用户正确扫码后激活绑定 */
export default async function ({
  requestBody: { body },
}: VerifyTotpBindProps): Promise<VerifyTotpBindResponse> {
  const { bindId, token } = body ?? {};

  if (!bindId || !token) {
    const error = new Error('参数不完整') as Error & { statusCode?: number; code?: string };
    error.code = 'PARAM_MISSING';
    error.statusCode = 400;
    throw error;
  }

  return verifyBindCore(bindId, token);
}
