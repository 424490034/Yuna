/**
 * 消息路由绑定创建接口
 * 创建新的绑定规则
 */
import { mutateOpenClawConfig } from '../../../../openclaw/gateway/config-delivery';
import type { LogicFuncProps } from '../../../router';
import type { BindingRule, BindingMatch, RawBindingData, ExtendedOpenClawConfig } from './types';
import {
  generateBindingId,
  formatErrorMessage,
  validateRequiredFields,
  getBindingsFromConfig,
} from './types';

/* 创建绑定参数 */
interface CreateBindingParams {
  agentId: string;
  channel: string;
  accountId?: string;
  peer?: BindingMatch['peer'];
  guildId?: string;
  teamId?: string;
  roles?: string[];
  userId?: string;
  comment?: string;
  priority?: number;
}

/* 响应类型 */
interface CreateBindingResponse {
  success: boolean;
  binding?: BindingRule;
  error?: string;
}

/* 创建绑定规则 */
export default async function createBinding(
  { requestBody }: LogicFuncProps<CreateBindingParams, unknown>,
): Promise<CreateBindingResponse> {
  try {
    const body = requestBody.body as CreateBindingParams | undefined;
    const {
      agentId,
      channel,
      accountId,
      peer,
      guildId,
      teamId,
      roles,
      userId,
      comment,
      priority,
    } = body ?? {};

    // 验证必填字段
    const validation = validateRequiredFields({ agentId, channel }, ['agentId', 'channel']);
    if (!validation.valid) {
      return { success: false, error: validation.error };
    }

    // 风险检查: agentId 和 channel 必须是字符串
    if (!agentId || !channel) {
      return { success: false, error: 'agentId 和 channel 是必填字段' };
    }

    // 构建匹配条件
    const match: BindingMatch = {
      channel,
      accountId,
      peer,
      guildId,
      teamId,
      roles,
      userId,
    };

    // 通过 config-delivery 创建新绑定
    let rule: BindingRule | undefined;
    await mutateOpenClawConfig((snapshot) => {
      const config = snapshot as ExtendedOpenClawConfig;
      const bindings = getBindingsFromConfig(config);

      const newBinding: RawBindingData = {
        agentId,
        match,
        comment,
        priority: priority ?? bindings.length,
      };

      bindings.push(newBinding);
      config.bindings = bindings;

      rule = {
        id: generateBindingId(bindings.length - 1),
        agentId,
        channel,
        accountId,
        match,
        comment,
        priority: newBinding.priority,
        enabled: true,
        createdAt: Date.now(),
      };
    });

    return { success: true, binding: rule };
  } catch (error) {
    return { success: false, error: formatErrorMessage(error) };
  }
}
