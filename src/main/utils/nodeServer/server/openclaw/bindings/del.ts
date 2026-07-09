/**
 * 消息路由绑定删除接口
 * 删除指定的绑定规则
 */
import { readOpenClawConfig, writeOpenClawConfig } from '../../../../openclaw/utils/channel-config';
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

    // 读取配置
    const config = (await readOpenClawConfig()) as ExtendedOpenClawConfig;
    const bindings = getBindingsFromConfig(config);

    // 解析索引
    const index = parseBindingId(id);
    if (index === null || index >= bindings.length) {
      return { success: false, error: '绑定规则不存在' };
    }

    // 删除绑定
    bindings.splice(index, 1);
    config.bindings = bindings;
    await writeOpenClawConfig(config);

    return { success: true };
  } catch (error) {
    return { success: false, error: formatErrorMessage(error) };
  }
}
