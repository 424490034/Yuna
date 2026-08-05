import { LogicFuncProps } from '../../router';
import { deleteBind as deleteBindCore } from './totpManager';

/** 删除绑定请求类型 */
export type DeleteTotpBindRequest = {
  bindId: string;
};

/** 删除绑定响应类型 */
export type DeleteTotpBindResponse = {
  success: boolean;
};

type DeleteTotpBindProps = LogicFuncProps<DeleteTotpBindRequest, DeleteTotpBindResponse>;

/** 删除指定绑定 */
export default async function ({
  requestBody: { body },
}: DeleteTotpBindProps): Promise<DeleteTotpBindResponse> {
  const bindId = body?.bindId?.trim();

  if (!bindId) {
    const error = new Error('参数不完整') as Error & { statusCode?: number; code?: string };
    error.code = 'PARAM_MISSING';
    error.statusCode = 400;
    throw error;
  }

  deleteBindCore(bindId);
  return { success: true };
}
