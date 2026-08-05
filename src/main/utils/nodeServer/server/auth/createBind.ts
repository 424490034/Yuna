import { LogicFuncProps } from '../../router';
import { createBind as createBindCore } from './totpManager';

/** 创建绑定请求类型 */
export type CreateTotpBindRequest = {
  label: string;
};

/** 创建绑定响应类型 */
export type CreateTotpBindResponse = {
  bind: { id: string; label: string; status: 'pending' | 'active'; createdAt: string };
  uri: string;
  qrCode: string;
};

type CreateTotpBindProps = LogicFuncProps<CreateTotpBindRequest, CreateTotpBindResponse>;

/** 创建新绑定 - 生成 Secret + 二维码 */
export default async function ({
  requestBody: { body },
}: CreateTotpBindProps): Promise<CreateTotpBindResponse> {
  const label = body?.label?.trim();

  if (!label) {
    const error = new Error('标签不能为空') as Error & { statusCode?: number; code?: string };
    error.code = 'LABEL_REQUIRED';
    error.statusCode = 400;
    throw error;
  }

  return await createBindCore(label);
}
