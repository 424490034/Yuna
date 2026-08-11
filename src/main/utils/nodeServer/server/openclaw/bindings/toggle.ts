/**
 * 消息路由绑定切换接口
 * 切换绑定规则的启用状态
 */
import { mutateOpenClawConfig } from '../../../../openclaw/gateway/config-delivery';
import type { LogicFuncProps } from '../../../router';
import type { BindingRule, RawBindingData, ExtendedOpenClawConfig } from './types';
import {
  isChannelBinding,
  parseBindingId,
  formatErrorMessage,
  validateBindingId,
  getBindingsFromConfig,
} from './types';

/* 切换绑定参数 */
interface ToggleBindingParams {
  id: string;
  enabled: boolean;
}

/* 响应类型 */
interface ToggleBindingResponse {
  success: boolean;
  binding?: BindingRule;
  error?: string;
}

/* 切换绑定规则状态 */
export default async function toggleBinding(
  { requestBody }: LogicFuncProps<ToggleBindingParams, unknown>,
): Promise<ToggleBindingResponse> {
  try {
    const body = requestBody.body as ToggleBindingParams | undefined;
    const id = body?.id;
    const enabled = body?.enabled;

    // 验证 ID
    const idValidation = validateBindingId(id);
    if (!idValidation.valid) {
      return { success: false, error: idValidation.error };
    }

    // 确保 id 和 enabled 存在
    if (!id) {
      return { success: false, error: '绑定规则 ID 不能为空' };
    }

    if (enabled === undefined) {
      return { success: false, error: 'enabled 参数不能为空' };
    }

    // 通过 config-delivery 切换启用状态
    let rule: BindingRule | undefined;
    let notFound = false;
    await mutateOpenClawConfig((snapshot) => {
      notFound = false;
      rule = undefined;
      const config = snapshot as ExtendedOpenClawConfig;
      const bindings = getBindingsFromConfig(config);

      // 解析索引
      const index = parseBindingId(id);
      if (index === null || index >= bindings.length) {
        notFound = true;
        return;
      }

      // 获取现有绑定
      const existingBinding = bindings[index];
      if (!isChannelBinding(existingBinding)) {
        notFound = true;
        return;
      }

      // 更新启用状态
      const updatedBinding: RawBindingData = {
        ...existingBinding,
        enabled,
      };

      // 保存更新
      bindings[index] = updatedBinding;
      config.bindings = bindings;

      // 构建返回规则
      rule = {
        id,
        agentId: updatedBinding.agentId,
        channel: updatedBinding.match.channel,
        accountId: updatedBinding.match.accountId,
        match: updatedBinding.match,
        enabled,
        createdAt: Date.now() - index * 1000,
        updatedAt: Date.now(),
      };
    });

    if (notFound) {
      return { success: false, error: '绑定规则不存在' };
    }

    return { success: true, binding: rule };
  } catch (error) {
    return { success: false, error: formatErrorMessage(error) };
  }
}
