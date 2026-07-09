/**
 * 消息路由绑定创建接口
 * 创建新的绑定规则
 */
import { readOpenClawConfig, writeOpenClawConfig } from '../../../../openclaw/utils/channel-config';
import type { LogicFuncProps } from '../../../router';
import type { BindingRule, BindingMatch, RawBindingData } from './types';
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

    // 读取配置
    const config = await readOpenClawConfig();
    const bindings = getBindingsFromConfig(config);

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

    // 创建新绑定
    const newBinding: RawBindingData = {
      agentId,
      match,
      comment,
      priority: priority ?? bindings.length,
    };

    // 添加到配置
    bindings.push(newBinding);
    config.bindings = bindings;
    await writeOpenClawConfig(config);

    // 构建返回规则
    const rule: BindingRule = {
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

    return { success: true, binding: rule };
  } catch (error) {
    return { success: false, error: formatErrorMessage(error) };
  }
}
