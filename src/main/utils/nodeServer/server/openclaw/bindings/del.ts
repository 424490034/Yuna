/**
 * 消息路由绑定删除接口
 * 删除指定的绑定规则
 */
import { mutateOpenClawConfig } from '../../../../openclaw/gateway/config-delivery';
import type { LogicFuncProps } from '../../../router';
import type { ExtendedOpenClawConfig } from './types';
import { parseBindingId, formatErrorMessage, validateBindingId, getBindingsFromConfig } from './types';

/* 删除绑定参数 */
interface DeleteBindingParams {
  id: string;
}

/* 响应类型 */
interface DeleteBindingResponse {
  success: boolean;
  error?: string;
}

/* 删除绑定规则 */
export default async function deleteBinding(
  { requestBody }: LogicFuncProps<DeleteBindingParams, unknown>,
): Promise<DeleteBindingResponse> {
  try {
    const body = requestBody.body as DeleteBindingParams | undefined;
    const id = body?.id;

    // 验证 ID
    const idValidation = validateBindingId(id);
    if (!idValidation.valid) {
      return { success: false, error: idValidation.error };
    }

    // 通过 config-delivery 删除绑定
    let notFound = false;
    await mutateOpenClawConfig((snapshot) => {
      notFound = false;
      const config = snapshot as ExtendedOpenClawConfig;
      const bindings = getBindingsFromConfig(config);

      // 解析索引
      const index = parseBindingId(id);
      if (index === null || index >= bindings.length) {
        notFound = true;
        return;
      }

      // 删除绑定
      bindings.splice(index, 1);
      config.bindings = bindings;
    });

    if (notFound) {
      return { success: false, error: '绑定规则不存在' };
    }

    return { success: true };
  } catch (error) {
    return { success: false, error: formatErrorMessage(error) };
  }
}
